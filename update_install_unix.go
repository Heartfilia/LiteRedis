//go:build darwin || linux

package main

import (
	"fmt"
	"os"
	"os/exec"
	"strings"
	"syscall"

	"golang.org/x/sys/unix"
)

func isWindowsInstallation() (bool, error) { return false, nil }

// shellQuote 把任意字符串安全地包成 POSIX shell 单引号字面量
func shellQuote(value string) string {
	return "'" + strings.ReplaceAll(value, "'", "'\"'\"'") + "'"
}

func openUpdateLease(path string, create bool) (*os.File, error) {
	flags := os.O_RDWR | unix.O_NOFOLLOW | unix.O_NONBLOCK
	if create {
		flags |= os.O_CREATE | os.O_EXCL
	}
	file, err := os.OpenFile(path, flags, 0600)
	if err != nil {
		return nil, err
	}
	if err := unix.Flock(int(file.Fd()), unix.LOCK_EX|unix.LOCK_NB); err != nil {
		_ = file.Close()
		return nil, err
	}
	return file, nil
}

// Linux can replace a regular executable without a separate .old backup.
func buildBinaryApplyScript(pid int, target, staged string) string {
	return fmt.Sprintf(`pid=%d
target=%s
staged=%s
if [ "$pid" -gt 0 ]; then
  while kill -0 "$pid" 2>/dev/null; do sleep 0.2; done
fi
if [ ! -f "$target" ] || [ ! -s "$staged" ] || [ ! -x "$staged" ] || ! mv -f "$staged" "$target"; then
  rm -f "$staged"
  exit 1
fi
exec "$target"
`, pid, shellQuote(target), shellQuote(staged))
}

// Pass the script directly, so no executable helper file survives the update.
func runDetachedShell(script string) error {
	cmd := exec.Command("/bin/sh", "-c", script)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if err := cmd.Start(); err != nil {
		return err
	}
	go func() { _ = cmd.Wait() }()
	return nil
}
