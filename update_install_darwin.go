//go:build darwin

package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// Keep the DMG and mount inside the download workspace. Only the final
// replacement needs a scratch directory on the installation volume.
func installDownloadedUpdate(assetPath string, asset ReleaseAsset, _ []byte) (string, bool, error) {
	if !strings.HasSuffix(strings.ToLower(asset.Name), ".dmg") {
		return "", false, fmt.Errorf("macOS 仅支持 dmg 更新包: %s", asset.Name)
	}
	bundle, err := currentAppBundle()
	if err != nil {
		return "", false, err
	}
	if strings.HasPrefix(bundle, "/Volumes/") {
		return "", false, fmt.Errorf("应用正在磁盘映像中运行，请先拖到「应用程序」后再更新")
	}
	if strings.Contains(bundle, "/AppTranslocation/") {
		return "", false, fmt.Errorf("应用被 Gatekeeper 限制在只读位置，请先执行 xattr -dr com.apple.quarantine \"/Applications/LiteRedis.app\" 后重新打开")
	}
	return stageMacUpdate(assetPath, bundle, runDetachedShell)
}

func stageMacUpdate(assetPath, bundle string, launch func(string) error) (string, bool, error) {
	stage, err := os.MkdirTemp(filepath.Dir(bundle), ".literedis-stage-*")
	if err != nil {
		return "", false, fmt.Errorf("安装目录不可写，请把应用移动到「应用程序」后重试: %w", err)
	}
	handedOff := false
	defer func() {
		if !handedOff {
			_ = os.RemoveAll(stage)
		}
	}()
	mountPoint := filepath.Join(filepath.Dir(assetPath), "mount")
	if err := os.Mkdir(mountPoint, 0700); err != nil {
		return "", false, err
	}
	defer os.Remove(mountPoint)

	if out, err := exec.Command("hdiutil", "attach", "-nobrowse", "-readonly", "-mountpoint", mountPoint, assetPath).CombinedOutput(); err != nil {
		return "", false, fmt.Errorf("挂载更新包失败: %s", strings.TrimSpace(string(out)))
	}
	defer func() { _ = exec.Command("hdiutil", "detach", mountPoint, "-force").Run() }()

	srcBundle, err := findAppBundle(mountPoint)
	if err != nil {
		return "", false, err
	}

	stagedBundle := filepath.Join(stage, "LiteRedis.app")
	if out, err := exec.Command("ditto", srcBundle, stagedBundle).CombinedOutput(); err != nil {
		return "", false, fmt.Errorf("复制新版本失败: %s", strings.TrimSpace(string(out)))
	}
	bin, err := os.Stat(filepath.Join(stagedBundle, "Contents", "MacOS", "LiteRedis"))
	if err != nil || !bin.Mode().IsRegular() || bin.Mode().Perm()&0111 == 0 || bin.Size() == 0 {
		return "", false, fmt.Errorf("更新包缺少可执行的 LiteRedis 程序")
	}
	script := buildApplyScript(os.Getpid(), bundle, stagedBundle, true)
	if err := launch(script); err != nil {
		return "", false, err
	}
	handedOff = true
	return "更新已就绪，应用正在重启", true, nil
}

// buildApplyScript 生成等待父进程退出后替换 .app 并重新拉起的脚本
func buildApplyScript(pid int, target, staged string, relaunch bool) string {
	launch := ""
	if relaunch {
		launch = "open \"$target\"\n"
	}
	return fmt.Sprintf(`#!/bin/sh
pid=%d
target=%s
staged=%s
workdir=%s
backup="$staged.old"
if [ "$pid" -gt 0 ]; then
  while kill -0 "$pid" 2>/dev/null; do sleep 0.2; done
fi
# Only touch this attempt's private staging directory. If rollback itself
# fails, preserve the original bundle in it for recovery.
trap 'rm -rf "$staged"; rmdir "$workdir" 2>/dev/null || :' EXIT
if [ ! -d "$staged" ] || [ -e "$backup" ] || ! mv "$target" "$backup"; then
  exit 1
fi
if ! mv "$staged" "$target"; then
  mv "$backup" "$target"
  exit 1
fi
rm -rf "$backup"
`+launch, pid, shellQuote(target), shellQuote(staged), shellQuote(filepath.Dir(staged)))
}

// currentAppBundle 从当前可执行文件反推出 .app 路径
func currentAppBundle() (string, error) {
	execPath, err := os.Executable()
	if err != nil {
		return "", err
	}
	if resolved, err := filepath.EvalSymlinks(execPath); err == nil {
		execPath = resolved
	}
	return appBundleForExecutable(execPath)
}

func appBundleForExecutable(execPath string) (string, error) {
	idx := strings.LastIndex(execPath, ".app/Contents/MacOS/")
	if idx < 0 {
		return "", fmt.Errorf("当前不是以 .app 形式运行，无法自动替换")
	}
	return execPath[:idx+len(".app")], nil
}

func findAppBundle(root string) (string, error) {
	entries, err := os.ReadDir(root)
	if err != nil {
		return "", err
	}
	for _, entry := range entries {
		if entry.IsDir() && strings.HasSuffix(entry.Name(), ".app") {
			return filepath.Join(root, entry.Name()), nil
		}
	}
	return "", fmt.Errorf("更新包中没有找到 .app")
}
