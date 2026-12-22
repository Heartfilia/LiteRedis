package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sync"
)

const migrationMarker = ".migrated-v1"

// Resolve lazily: package imports (including Wails binding generation) must not
// migrate user data. NewServer needs the API token before the window is shown.
var userStorage = sync.OnceValue(prepareStorage)

type storagePaths struct {
	paths map[string]string
	errs  map[string]error
}

func storageFile(name string) (string, error) {
	s := userStorage()
	path, err := s.paths[name], s.errs[name]
	if path == "" && err == nil {
		return "", fmt.Errorf("unknown LiteRedis storage file: %s", name)
	}
	return path, err
}

func KnownHostsPath() (string, error) { return storageFile("ssh_known_hosts.json") }
func APITokenPath() (string, error)   { return storageFile("api_token") }

func regularFileExists(path string) (bool, error) {
	info, err := os.Lstat(path)
	if os.IsNotExist(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if !info.Mode().IsRegular() {
		return false, fmt.Errorf("expected a regular file: %s", path)
	}
	return true, nil
}

// UserDataDir returns a private LiteRedis subdirectory. Refuse symlinks and
// never put credentials into a relative path or a shared system temp folder.
func UserDataDir(subdir string, create bool) (string, error) {
	dir, err := os.UserHomeDir()
	if err != nil || !filepath.IsAbs(dir) {
		return "", errors.New("无法确定用户主目录")
	}
	if subdir != "config" && subdir != "logs" && subdir != "updates" {
		return "", errors.New("invalid LiteRedis directory")
	}
	for _, part := range []string{".literedis", subdir} {
		dir = filepath.Join(dir, part)
		if create {
			if err := os.Mkdir(dir, 0700); err != nil && !os.IsExist(err) {
				return "", err
			}
		}
		info, err := os.Lstat(dir)
		if err != nil {
			return "", err
		}
		if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
			return "", fmt.Errorf("expected a directory: %s", dir)
		}
	}
	return dir, nil
}

func prepareStorage() storagePaths {
	s := storagePaths{paths: make(map[string]string), errs: make(map[string]error)}
	configDir, configErr := UserDataDir("config", true)
	logDir, logErr := UserDataDir("logs", true)
	for _, name := range []string{"connections.json", "window.json", "ssh_known_hosts.json", "api_token", "connection-debug.log", "connection-debug.log.old"} {
		dir, err := configDir, configErr
		if name == "connection-debug.log" || name == "connection-debug.log.old" {
			dir, err = logDir, logErr
		}
		if err != nil {
			s.errs[name] = err
			continue
		}
		s.paths[name] = filepath.Join(dir, name)
	}
	if configErr == nil {
		configErr = s.migrate(configDir)
	}
	if configErr != nil {
		for name := range s.paths {
			s.errs[name] = configErr
		}
	}
	return s
}

// Serialize first launches with normal saves. Publish the marker last, so a
// partial migration resumes per file but later deletions never revive old data.
func (s storagePaths) migrate(dir string) error {
	marker := filepath.Join(dir, migrationMarker)
	done, err := regularFileExists(marker)
	if err != nil {
		return err
	}
	if !done {
		unlock, err := lockConfigFile(s.paths["connections.json"]+".lock", true)
		if err != nil {
			return err
		}
		defer unlock()
		// A second process may have finished the migration while we waited.
		done, err = regularFileExists(marker)
		if err != nil {
			return err
		}
	}
	for name, dst := range s.paths {
		if done && name == "connections.json" {
			continue // checked under the store lock on each read
		}
		exists, err := regularFileExists(dst)
		if err == nil && !exists {
			err = checkInterruptedSave(dst)
			if err == nil && !done {
				err = migrateMissingFile(name, dst)
			}
		}
		if err != nil {
			// An unreadable source must not become an empty, writable store.
			s.errs[name] = fmt.Errorf("LiteRedis %s: %w", name, err)
		}
	}
	if !done && len(s.errs) == 0 {
		return AtomicWriteFile(marker, []byte("1\n"), 0600)
	}
	return nil
}

func checkInterruptedSave(path string) error {
	backup := path + ".replacing.bak"
	exists, err := regularFileExists(backup)
	if exists {
		return fmt.Errorf("restore interrupted save from %s before continuing", backup)
	}
	return err
}

func migrateMissingFile(name, dst string) error {
	legacy, err := os.UserConfigDir()
	if err != nil || !filepath.IsAbs(legacy) {
		return errors.New("无法确定原配置目录")
	}
	src := filepath.Join(legacy, "LiteRedis", name)
	if name == "connections.json" {
		// Coordinate with a running old version without creating or copying its lock.
		unlock, err := lockConfigFile(src+".lock", false)
		if err == nil {
			defer unlock()
		} else if !os.IsNotExist(err) {
			return err
		}
	}
	exists, err := regularFileExists(src)
	if err != nil {
		return err
	}
	if !exists {
		return checkInterruptedSave(src)
	}
	input, err := os.Open(src)
	if err != nil {
		return err
	}
	defer input.Close()
	if err := copyMissingFile(input, dst); err != nil {
		return fmt.Errorf("migration from %s failed: %w", src, err)
	}
	return nil
}

// CreateTokenIfMissing lets concurrent first launches agree on one token.
func CreateTokenIfMissing(path, token string) error {
	return copyMissingFile(bytes.NewBufferString(token+"\n"), path)
}

func copyMissingFile(input io.Reader, dst string) error {
	// Stage on the destination volume. The source and destination never share
	// an inode, and a concurrently created destination takes precedence.
	tmp, err := os.CreateTemp(filepath.Dir(dst), ".migrate-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	if _, err := io.Copy(tmp, input); err != nil {
		return err
	}
	if err := tmp.Sync(); err != nil {
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if filepath.Base(dst) == "connections.json" {
		data, err := os.ReadFile(tmp.Name())
		if err != nil {
			return err
		}
		if err := decodeConfig(data, &ConfigStore{}); err != nil {
			return fmt.Errorf("invalid legacy configuration; original preserved: %w", err)
		}
	}
	err = publishMissingFile(tmp.Name(), dst)
	if errors.Is(err, os.ErrExist) {
		if exists, statErr := regularFileExists(dst); exists || statErr != nil {
			return statErr
		}
	}
	return err
}

func decodeConfig(data []byte, store *ConfigStore) error {
	if bytes.Equal(bytes.TrimSpace(data), []byte("null")) {
		return errors.New("expected a configuration object")
	}
	return json.Unmarshal(data, store)
}
