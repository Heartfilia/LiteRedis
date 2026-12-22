//go:build !windows

package config

import (
	"os"

	"golang.org/x/sys/unix"
)

func tryStoreLock(f *os.File) (bool, error) {
	err := unix.Flock(int(f.Fd()), unix.LOCK_EX|unix.LOCK_NB)
	if err == unix.EWOULDBLOCK || err == unix.EINTR {
		return false, nil
	}
	return err == nil, err
}

func unlockStoreFile(f *os.File) {
	_ = unix.Flock(int(f.Fd()), unix.LOCK_UN)
}

// os.Rename would overwrite the destination. The caller unlinks the temp file.
func publishMissingFile(tmp, dst string) error {
	return os.Link(tmp, dst)
}
