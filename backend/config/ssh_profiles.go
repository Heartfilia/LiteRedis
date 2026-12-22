package config

import (
	"fmt"
	"reflect"
	"strings"
	"time"

	"github.com/google/uuid"
)

func normalizeSSH(cfg SSHConfig) SSHConfig {
	cfg.Host = strings.TrimSpace(cfg.Host)
	cfg.User = strings.TrimSpace(cfg.User)
	cfg.PrivateKeyPath = strings.TrimSpace(cfg.PrivateKeyPath)
	if cfg.Port == 0 {
		cfg.Port = 22
	}
	// Passwords and private-key passphrases are intentionally not trimmed.
	return cfg
}

func ValidateSSHConfig(cfg SSHConfig) error {
	if strings.TrimSpace(cfg.Host) == "" || strings.TrimSpace(cfg.User) == "" {
		return fmt.Errorf("SSH host and user are required")
	}
	if cfg.Port < 1 || cfg.Port > 65535 {
		return fmt.Errorf("SSH port must be between 1 and 65535")
	}
	return nil
}

// Migrate legacy inline SSH settings in memory. Stable IDs keep reads idempotent;
// migration is persisted only with the next explicit configuration save. Identical
// credentials share a profile; different credentials on the same host stay separate.
func ensureSSHProfiles(store *ConfigStore) {
	for i := range store.Connections {
		conn := &store.Connections[i]
		if conn.SSHProfileID == "" && conn.SSH != nil && conn.SSH.Host != "" {
			ssh := normalizeSSH(*conn.SSH)
			for _, profile := range store.SSHProfiles {
				if reflect.DeepEqual(profile.SSH, ssh) {
					conn.SSHProfileID = profile.ID
					break
				}
			}
			if conn.SSHProfileID == "" {
				id := uuid.NewSHA1(uuid.NameSpaceURL, []byte("LiteRedis/ssh/"+conn.ID)).String()
				for n := 2; sshIDUsed(store, id); n++ {
					id = uuid.NewSHA1(uuid.NameSpaceURL, []byte(fmt.Sprintf("LiteRedis/ssh/%s/%d", conn.ID, n))).String()
				}
				name := strings.TrimSpace(conn.Name) + " SSH"
				for n := 2; sshNameUsed(store, name, ""); n++ {
					name = fmt.Sprintf("%s SSH (%d)", strings.TrimSpace(conn.Name), n)
				}
				store.SSHProfiles = append(store.SSHProfiles, SSHProfile{ID: id, Name: name, SSH: ssh, CreatedAt: conn.CreatedAt, UpdatedAt: conn.UpdatedAt})
				conn.SSHProfileID = id
			}
		}
		// Keep an inline snapshot for old exports and existing transport code.
		// A dangling reference must never silently fall back to stale credentials.
		_ = resolveConnectionSSH(store, conn)
	}
}

func sshIDUsed(store *ConfigStore, id string) bool {
	for _, profile := range store.SSHProfiles {
		if profile.ID == id {
			return true
		}
	}
	return false
}

func sshNameUsed(store *ConfigStore, name, exceptID string) bool {
	for _, profile := range store.SSHProfiles {
		if profile.ID != exceptID && strings.EqualFold(profile.Name, name) {
			return true
		}
	}
	return false
}

func resolveConnectionSSH(store *ConfigStore, cfg *ConnectionConfig) error {
	if cfg.SSHProfileID == "" {
		return nil // Legacy inline configurations remain valid.
	}
	for _, profile := range store.SSHProfiles {
		if profile.ID == cfg.SSHProfileID {
			ssh := profile.SSH
			cfg.SSH = &ssh
			return nil
		}
	}
	if cfg.SSHEnabled {
		return fmt.Errorf("SSH account no longer exists; choose an SSH account again")
	}
	return nil
}

func ResolveConnectionSSH(cfg ConnectionConfig) (ConnectionConfig, error) {
	if cfg.SSHProfileID == "" {
		return cfg, nil
	}
	store, err := readStore()
	if err != nil {
		return cfg, err
	}
	err = resolveConnectionSSH(store, &cfg)
	return cfg, err
}

func ListSSHProfiles() ([]SSHProfile, error) {
	store, err := readStore()
	if err != nil {
		return nil, err
	}
	if store.SSHProfiles == nil {
		return []SSHProfile{}, nil
	}
	return store.SSHProfiles, nil
}

func SaveSSHProfile(profile SSHProfile) (SSHProfile, error) {
	profile.Name = strings.TrimSpace(profile.Name)
	profile.SSH = normalizeSSH(profile.SSH)
	if profile.Name == "" {
		return profile, fmt.Errorf("SSH account name is required")
	}
	if err := ValidateSSHConfig(profile.SSH); err != nil {
		return profile, err
	}
	store, release, err := beginStoreUpdate()
	if err != nil {
		return profile, err
	}
	defer release()
	if sshNameUsed(store, profile.Name, profile.ID) {
		return profile, fmt.Errorf("SSH account name already exists")
	}
	for i, existing := range store.SSHProfiles {
		if existing.ID == profile.ID {
			if !existing.UpdatedAt.Equal(profile.UpdatedAt) {
				return profile, errStaleConfig
			}
			profile.UpdatedAt = nextUpdatedAt(existing.UpdatedAt)
			profile.CreatedAt = existing.CreatedAt
			// A connection form (or Connect action) based on the old tunnel must
			// become stale too. Renaming the account alone changes no transport.
			if existing.SSH != profile.SSH {
				for j := range store.Connections {
					conn := &store.Connections[j]
					if conn.SSHEnabled && conn.SSHProfileID == profile.ID {
						conn.UpdatedAt = nextUpdatedAt(conn.UpdatedAt)
					}
				}
			}
			store.SSHProfiles[i] = profile
			return profile, saveStore(store)
		}
	}
	if profile.ID != "" {
		return profile, errStaleConfig
	}
	profile.ID = uuid.NewString()
	profile.CreatedAt = time.Now()
	profile.UpdatedAt = profile.CreatedAt
	store.SSHProfiles = append(store.SSHProfiles, profile)
	return profile, saveStore(store)
}

func DeleteSSHProfile(id string, updatedAt time.Time) error {
	store, release, err := beginStoreUpdate()
	if err != nil {
		return err
	}
	defer release()
	for _, conn := range store.Connections {
		if conn.SSHProfileID == id {
			return fmt.Errorf("SSH account is used by Redis connection %q; unlink it first", conn.Name)
		}
	}
	for i, profile := range store.SSHProfiles {
		if profile.ID == id {
			if !profile.UpdatedAt.Equal(updatedAt) {
				return errStaleConfig
			}
			store.SSHProfiles = append(store.SSHProfiles[:i], store.SSHProfiles[i+1:]...)
			return saveStore(store)
		}
	}
	return errStaleConfig
}
