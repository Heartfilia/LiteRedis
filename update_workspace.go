package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"

	"LiteRedis/backend/config"
)

const updateLeaseName = ".active"

// Only an actual download creates ~/.literedis/updates. Never fall back to a
// shared temporary directory or follow a redirected cache during cleanup.
func updateCacheDir(create bool) (string, error) {
	return config.UserDataDir("updates", create)
}

func newUpdateWorkspace() (string, *os.File, error) {
	root, err := updateCacheDir(true)
	if err != nil {
		return "", nil, err
	}
	dir, err := os.MkdirTemp(root, updateTempPrefix+"*")
	if err != nil {
		return "", nil, err
	}
	lease, err := openUpdateLease(filepath.Join(dir, updateLeaseName), true)
	if err != nil {
		_ = removeUpdateFiles(dir)
		return "", nil, err
	}
	return dir, lease, nil
}

func cleanupUpdateCache() {
	cutoff := time.Now().Add(-updateTempMaxAge)
	if root, err := updateCacheDir(false); err == nil {
		_ = cleanupStaleUpdateDirs(root, cutoff)
	}
	// Older builds downloaded into the system temp directory.
	_ = cleanupStaleUpdateDirs(os.TempDir(), cutoff)
}

func isUpdateWorkspace(name string) bool {
	for _, prefix := range []string{updateTempPrefix, "litetredis-update-"} {
		if suffix, ok := strings.CutPrefix(name, prefix); ok && suffix != "" && strings.Trim(suffix, "0123456789") == "" {
			return true
		}
	}
	return false
}

// Never recursively delete an update directory: an interrupted DMG detach
// could leave a filesystem mounted inside it. Keep unknown files intact.
func removeUpdateFiles(dir string) error {
	info, err := os.Lstat(dir)
	if err != nil || !info.IsDir() {
		return err
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return err
	}
	for _, name := range []string{"SHA256SUMS", windowsInstaller, windowsPortable,
		"LiteRedis-macos-arm64.dmg", "LiteRedis-macos-amd64.dmg", "LiteRedis-linux-amd64.tar.gz",
		"mount", updateLeaseName} {
		if err := root.Remove(name); err != nil && !os.IsNotExist(err) {
			_ = root.Close()
			return err
		}
	}
	_ = root.Close()
	return os.Remove(dir)
}

func cleanupStaleUpdateDirs(root string, cutoff time.Time) error {
	entries, err := os.ReadDir(root)
	if err != nil {
		return err
	}
	var firstErr error
	for _, entry := range entries {
		if !entry.IsDir() || !isUpdateWorkspace(entry.Name()) {
			continue
		}
		info, err := entry.Info()
		if err != nil || !info.ModTime().Before(cutoff) {
			continue
		}
		dir := filepath.Join(root, entry.Name())
		lease, err := openUpdateLease(filepath.Join(dir, updateLeaseName), false)
		if err == nil {
			// Workspaces are single-use; a released lease is never re-acquired.
			_ = lease.Close()
		} else if !errors.Is(err, os.ErrNotExist) {
			continue // Still downloading, waiting for exit, or inaccessible.
		}
		if err := removeUpdateFiles(dir); err != nil && firstErr == nil {
			firstErr = err
		}
	}
	return firstErr
}

func scheduleUpdateCleanup(path string, delay time.Duration) {
	time.AfterFunc(delay, func() { _ = removeUpdateFiles(path) })
}
