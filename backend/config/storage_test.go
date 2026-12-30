package config

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
)

// Reset the lazy resolver only in these serial tests to simulate new launches.
func isolatedStorageHome(t *testing.T) (string, string) {
	t.Helper()
	home := filepath.Join(t.TempDir(), "Test 用户")
	if err := os.Mkdir(home, 0700); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"HOME", "USERPROFILE", "APPDATA", "XDG_CONFIG_HOME"} {
		t.Setenv(key, home)
	}
	dir, err := os.UserConfigDir()
	if err != nil || !strings.HasPrefix(dir+string(os.PathSeparator), home+string(os.PathSeparator)) {
		t.Fatal("legacy configuration is not isolated", err)
	}
	old := userStorage
	userStorage = sync.OnceValue(prepareStorage)
	t.Cleanup(func() { userStorage = old })
	return filepath.Join(dir, "LiteRedis"), filepath.Join(home, ".literedis")
}

func writeFixture(t *testing.T, path, data string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
}

func TestSharedStorageIgnoresOldDirectoryOnFirstLaunch(t *testing.T) {
	legacy, home := isolatedStorageHome(t)
	files := map[string]string{
		"connections.json":         `{"connections":[{"id":"old"}],"settings":{"last_seen_version":"v0.9.1"}}`,
		"window.json":              `{"x":42,"width":1500,"height":900}`,
		"api_token":                strings.Repeat("a", 32),
		"ssh_known_hosts.json":     `{"hosts":{"old:22":{"fingerprint":"old"}}}`,
		"connection-debug.log":     "old log",
		"connection-debug.log.old": "old backup",
	}
	for name, content := range files {
		writeFixture(t, filepath.Join(legacy, name), content)
	}
	if list, err := ListConnections(); err != nil || len(list) != 0 {
		t.Fatalf("new home should start empty: %v", err)
	}
	if settings, err := GetSettings(); err != nil || settings.LastSeenVersion != "" || LoadWindowState().X != -1 {
		t.Fatal("inherited legacy preferences", err)
	}
	for _, name := range []string{"connections.json", "window.json", "api_token", "ssh_known_hosts.json", ".migrated-v1"} {
		if _, err := os.Lstat(filepath.Join(home, "config", name)); !os.IsNotExist(err) {
			t.Fatalf("unexpected file in new home: %s", name)
		}
	}
	if _, err := SaveConnection(ConnectionConfig{Name: "current", Host: "current.invalid"}); err != nil {
		t.Fatal(err)
	}
	AppendDebugLog("current log")
	if data, err := os.ReadFile(DebugLogPath()); err != nil || strings.Contains(string(data), "old log") || !strings.Contains(string(data), "current log") {
		t.Fatal("unexpected debug log", err)
	}
	if _, err := os.Stat(DebugLogPath() + ".old"); !os.IsNotExist(err) {
		t.Fatal("old log backup was imported")
	}
	if _, err := os.Lstat(filepath.Join(legacy, "connections.json.lock")); !os.IsNotExist(err) {
		t.Fatal("legacy lock created")
	}
	for name, content := range files {
		if data, err := os.ReadFile(filepath.Join(legacy, name)); err != nil || string(data) != content {
			t.Fatal("original changed", name, err)
		}
	}
}

func TestSharedStorageUsesExistingFilesWithoutMarker(t *testing.T) {
	legacy, home := isolatedStorageHome(t)
	files := map[string]string{
		"connections.json": `{"version":1,"connections":[{"id":"shared","name":"before","read_only":true,"ssh_enabled":true,"ssh_profile_id":"jump"}],
			"ssh_profiles":[{"id":"jump","name":"ssh","ssh":{"host":"jump.invalid","private_key_path":"/fixture/key"}}],
			"settings":{"revision":19,"language":"en","onboarding_done":true,"local_api_enabled":true,"local_api_port":12345,"scan_default_migrated":true,
			"opened_release_notes":{"0.9.0":true},"command_history":["PING"]}}`,
		"window.json":              `{"x":42,"y":12,"width":1420,"height":860}`,
		"api_token":                strings.Repeat("a", 32) + "\n",
		"ssh_known_hosts.json":     `{"hosts":{"jump.invalid:22":{"fingerprint":"test"}}}`,
		"connection-debug.log":     "prior log\n",
		"connection-debug.log.old": "prior rotation\n",
	}
	for name, content := range files {
		folder := "config"
		if strings.HasPrefix(name, "connection-debug") {
			folder = "logs"
		}
		writeFixture(t, filepath.Join(home, folder, name), content)
	}
	writeFixture(t, filepath.Join(legacy, "api_token"), strings.Repeat("b", 32))
	// Even a non-file at the obsolete marker path must not block loading.
	if err := os.Mkdir(filepath.Join(home, "config", ".migrated-v1"), 0700); err != nil {
		t.Fatal(err)
	}
	if ConfigPath() != filepath.Join(home, "config", "connections.json") || DebugLogPath() != filepath.Join(home, "logs", "connection-debug.log") {
		t.Fatal("diagnostics do not report home paths")
	}
	if path, err := KnownHostsPath(); err != nil || path != filepath.Join(home, "config", "ssh_known_hosts.json") {
		t.Fatal("unexpected SSH host path", err)
	}
	conn, err := GetConnection("shared")
	if err != nil || conn == nil || !conn.ReadOnly || conn.SSH == nil || conn.SSH.PrivateKeyPath != "/fixture/key" {
		t.Fatal("lost SSH reference or read-only status", err)
	}
	s, err := GetSettings()
	if err != nil || s.Revision != 19 || s.Language != "en" || !s.OnboardingDone || !s.OpenedReleaseNotes["0.9.0"] || len(s.CommandHistory) != 1 {
		t.Fatal("lost preferences, history or revision", err)
	}
	if s.LocalAPIEnabled || s.KeyScanCount == 0 || s.SearchHistoryLimit == 0 {
		t.Fatal("partial settings lost safe defaults")
	}
	if first, err := MarkVersionSeen("v0.9.0"); first || err != nil {
		t.Fatal("previously opened release notes reopened", err)
	}
	ws := LoadWindowState()
	if ws.X != 42 || ws.Width != 1420 {
		t.Fatal("window state not restored")
	}
	ws.X++
	if err := SaveWindowState(ws); err != nil {
		t.Fatal(err)
	}
	AppendDebugLog("new entry")
	if err := DeleteConnection(conn.ID, conn.UpdatedAt); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(home, "config", "api_token")); err != nil {
		t.Fatal(err)
	}
	userStorage = sync.OnceValue(prepareStorage)
	if list, err := ListConnections(); err != nil || len(list) != 0 || LoadWindowState().X != 43 {
		t.Fatal("legacy state restored after restart", err)
	}
	if _, err := os.Stat(filepath.Join(home, "config", "api_token")); !os.IsNotExist(err) {
		t.Fatal("deleted token resurrected from old configuration")
	}
}

func TestSharedStorageRejectsInvalidFilesIndependently(t *testing.T) {
	_, home := isolatedStorageHome(t)
	dir := filepath.Join(home, "config")
	writeFixture(t, filepath.Join(dir, "connections.json"), `{"connections":[{"id":"new"}]}`)
	if err := os.Mkdir(filepath.Join(dir, "window.json"), 0700); err != nil {
		t.Fatal(err)
	}
	if list, err := ListConnections(); err != nil || len(list) != 1 || list[0].ID != "new" {
		t.Fatal("existing configuration was replaced", err)
	}
	if err := SaveWindowState(WindowState{}); err == nil {
		t.Fatal("blocked destination was treated as a new file")
	}
}

func TestSharedStorageDoesNotOverwriteDamagedStore(t *testing.T) {
	for _, location := range []string{"current", "interrupted-save"} {
		t.Run(location, func(t *testing.T) {
			legacy, home := isolatedStorageHome(t)
			old := filepath.Join(legacy, "connections.json")
			current := filepath.Join(home, "config", "connections.json")
			writeFixture(t, old, `{"connections":[{"id":"old"}]}`)
			broken := current
			if location == "interrupted-save" {
				broken += ".replacing.bak"
			}
			writeFixture(t, broken, `{"connections":`)
			if _, err := SaveConnection(ConnectionConfig{Name: "blocked"}); err == nil {
				t.Fatal("invalid configuration accepted a write")
			}
			if data, err := os.ReadFile(broken); err != nil || string(data) != `{"connections":` {
				t.Fatal("damaged original overwritten")
			}
			if broken != current {
				if _, err := os.Stat(current); !os.IsNotExist(err) {
					t.Fatal("unexpected file after interrupted save")
				}
			}
		})
	}
}

func TestSharedStorageTokenCreationDoesNotClobber(t *testing.T) {
	dir := t.TempDir()
	dst := filepath.Join(dir, "api_token")
	if err := CreateTokenIfMissing(dst, "first"); err != nil {
		t.Fatal(err)
	}
	if err := CreateTokenIfMissing(dst, "second"); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(dst); err != nil || string(data) != "first\n" {
		t.Fatal("replaced a concurrent save")
	}
	if info, err := os.Stat(dst); err != nil || (runtime.GOOS != "windows" && info.Mode().Perm() != 0600) {
		t.Fatal("insecure token permissions", err)
	}
}
