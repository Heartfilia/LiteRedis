package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
)

// Resolve lazily so importing the package never touches the user's home.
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

func KnownHostsPath() (string, error)       { return storageFile("ssh_known_hosts.json") }
func APITokenPath() (string, error)         { return storageFile("api_token") }
func OperationHistoryPath() (string, error) { return storageFile("operation-history.json") }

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
	for _, name := range []string{"connections.json", "window.json", "ssh_known_hosts.json", "api_token", "operation-history.json", "connection-debug.log"} {
		dir, err := configDir, configErr
		if name == "connection-debug.log" {
			dir, err = logDir, logErr
		}
		if err != nil {
			s.errs[name] = err
			continue
		}
		dst := filepath.Join(dir, name)
		s.paths[name] = dst
		if name == "connections.json" {
			continue // checked under the store lock on each read
		}
		exists, err := regularFileExists(dst)
		if err == nil && !exists {
			err = checkInterruptedSave(dst)
		}
		if err != nil {
			s.errs[name] = fmt.Errorf("LiteRedis %s: %w", name, err)
		}
	}
	return s
}

func checkInterruptedSave(path string) error {
	backup := path + ".replacing.bak"
	exists, err := regularFileExists(backup)
	if exists {
		return fmt.Errorf("restore interrupted save from %s before continuing", backup)
	}
	return err
}

// CreateTokenIfMissing lets concurrent first launches agree on one token.
func CreateTokenIfMissing(dst, token string) error {
	tmp, err := os.CreateTemp(filepath.Dir(dst), ".api-token-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	if _, err := tmp.WriteString(token + "\n"); err != nil {
		return err
	}
	if err := tmp.Sync(); err != nil {
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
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
