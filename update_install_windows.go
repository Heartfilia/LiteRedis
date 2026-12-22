//go:build windows

package main

import (
	"bufio"
	_ "embed"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

//go:embed build/windows/apply-update.ps1
var windowsUpdateScript string

const uninstallKey = `Software\Microsoft\Windows\CurrentVersion\Uninstall\LiteRedisLiteRedis`

// Both the downloader and the PowerShell helper keep a shared handle until
// handoff. An exclusive open succeeds only when neither is using the package.
func openUpdateLease(path string, create bool) (*os.File, error) {
	if create {
		return os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0600)
	}
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return nil, err
	}
	handle, err := windows.CreateFile(name, windows.GENERIC_READ, 0, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return nil, err
	}
	return os.NewFile(uintptr(handle), path), nil
}

func isWindowsInstallation() (bool, error) {
	exe, err := os.Executable()
	if err != nil {
		return false, err
	}
	key, err := registry.OpenKey(registry.LOCAL_MACHINE, uninstallKey, registry.QUERY_VALUE|registry.WOW64_64KEY)
	if errors.Is(err, registry.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	defer key.Close()
	location, _, err := key.GetStringValue("InstallLocation")
	if err != nil && !errors.Is(err, registry.ErrNotExist) {
		return false, err
	}
	// Older Wails installers only registered the path as DisplayIcon.
	var icon string
	if location == "" {
		icon, _, err = key.GetStringValue("DisplayIcon")
		if err != nil {
			return false, err
		}
	}
	return matchesInstalledExe(exe, location, icon), nil
}

func matchesInstalledExe(exe, location, icon string) bool {
	registered := strings.Trim(strings.TrimSuffix(icon, ",0"), `"`)
	if location != "" {
		registered = filepath.Join(location, windowsPortable)
	}
	if !filepath.IsAbs(registered) {
		return false
	}
	return strings.EqualFold(filepath.Clean(exe), filepath.Clean(registered))
}

func installDownloadedUpdate(assetPath string, asset ReleaseAsset, manifest []byte) (string, bool, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", false, err
	}
	installed, err := isWindowsInstallation()
	if err != nil {
		return "", false, err
	}
	if (installed && asset.Name != windowsInstaller) || (!installed && asset.Name != windowsPortable) {
		return "", false, fmt.Errorf("安装方式已变化，请重新检查更新")
	}
	digest, err := checksumForAsset(manifest, asset.Name)
	if err != nil {
		return "", false, err
	}
	if !installed {
		probe, err := os.CreateTemp(filepath.Dir(exe), ".literedis-write-*")
		if err != nil {
			return "", false, fmt.Errorf("便携版所在目录不可写，请移至可写目录后重试: %w", err)
		}
		probe.Close()
		_ = os.Remove(probe.Name())
	}
	if err := startWindowsUpdate(exe, assetPath, digest, installed, nil); err != nil {
		return "", false, err
	}
	if installed {
		return "更新已就绪，退出后请确认 Windows 安装权限请求", true, nil
	}
	return "更新已就绪，退出后将自动替换并重新打开", true, nil
}

// Keep the helper at the current user's privilege level. Only the verified
// NSIS installer requests UAC. Paths are data, never interpolated into code.
func startWindowsUpdate(exe, assetPath, digest string, installed bool, diagnostics *os.File) error {
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return err
	}
	ps := filepath.Join(system, `WindowsPowerShell\v1.0\powershell.exe`)
	cmd := exec.Command(ps, "-NoProfile", "-NonInteractive", "-Command", windowsUpdateScript)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
	cmd.Dir = system
	cmd.Env = append(os.Environ(), "LR_PARENT="+strconv.Itoa(os.Getpid()), "LR_TARGET="+exe,
		"LR_PACKAGE="+assetPath, "LR_SHA256="+digest, "LR_INSTALLED="+strconv.FormatBool(installed),
		"LR_UPDATE_DIAGNOSTICS="+strconv.FormatBool(diagnostics != nil))
	if diagnostics != nil {
		// Pass the handle directly: the app exits before the helper reports errors.
		cmd.Stderr = diagnostics
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	// Do not quit the app if the helper could not load or bind to our PID.
	ready := make(chan bool, 1)
	go func() {
		line, err := bufio.NewReader(stdout).ReadString('\n')
		ready <- err == nil && strings.TrimSpace(line) == "ready"
		_ = cmd.Wait()
	}()
	select {
	case ok := <-ready:
		if ok {
			return nil
		}
	case <-time.After(15 * time.Second):
	}
	_ = cmd.Process.Kill()
	return fmt.Errorf("无法启动 Windows 更新助手，请检查系统 PowerShell 是否可用")
}
