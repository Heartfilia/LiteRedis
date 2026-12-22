package config

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestSharedConnectionRejectsOldForms(t *testing.T) {
	useTestConfigPath(t)
	first, err := SaveConnection(ConnectionConfig{Name: "one", Host: "localhost"})
	if err != nil {
		t.Fatal(err)
	}
	next := first
	next.ReadOnly = true
	next, err = SaveConnection(next)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := SaveConnection(first); err != errStaleConfig {
		t.Fatalf("old connection: %v", err)
	}
	if err := ReorderConnections([]ConnectionOrderItem{{ID: first.ID, UpdatedAt: first.UpdatedAt}}); err != errStaleConfig {
		t.Fatalf("old reorder: %v", err)
	}
	if err := DeleteConnection(first.ID, first.UpdatedAt); err != errStaleConfig {
		t.Fatalf("old delete: %v", err)
	}
	if err := DeleteConnection(next.ID, next.UpdatedAt); err != nil {
		t.Fatal(err)
	}
	if err := DeleteConnection(next.ID, next.UpdatedAt); err != errStaleConfig {
		t.Fatalf("already deleted: %v", err)
	}
	if _, err := SaveConnection(next); err != errStaleConfig {
		t.Fatalf("deleted connection: %v", err)
	}
	if list, err := ListConnections(); err != nil || len(list) != 0 {
		t.Fatalf("resurrected deleted connection: %v", err)
	}
}

// Launch the same config package from two application directories. Keep the
// normal home and legacy config paths in each child, including USERPROFILE on Windows.
func TestSharedStoreTwoInstances(t *testing.T) {
	if role := os.Getenv("LITEREDIS_STORE_INSTANCE"); role != "" {
		in := bufio.NewScanner(os.Stdin)
		barrier := func(value string) {
			fmt.Println(value)
			if !in.Scan() {
				t.Fatal("parent disconnected")
			}
		}
		barrier("ready")
		barrier(ConfigPath())
		if role == "holder" {
			if _, _, err := beginStoreUpdate(); err != nil {
				t.Fatal(err)
			}
			barrier("locked") // parent kills this process while it holds the lock
			return
		}
		list, err := ListConnections()
		if err != nil || len(list) != 2 {
			t.Fatalf("initial records: %d, %v", len(list), err)
		}
		barrier("loaded")
		version := "v0.9.0"
		if role == "portable" {
			version = "0.9.0"
		}
		first, err := MarkVersionSeen(version)
		if err != nil {
			t.Fatal(err)
		}
		barrier(fmt.Sprint(first))
		if _, err := SaveConnection(ConnectionConfig{Name: role, Host: "localhost"}); err != nil {
			t.Fatal(err)
		}
		list[0].Name = role + "-edited"
		_, err = SaveConnection(list[0])
		if err != nil && err != errStaleConfig {
			t.Fatal(err)
		}
		barrier(fmt.Sprint(err == nil))
		if _, err := SaveConnection(list[1]); err != errStaleConfig {
			t.Fatalf("stale save after deletion: %v", err)
		}
		if err := DeleteConnection(list[0].ID, list[0].UpdatedAt); err != errStaleConfig {
			t.Fatalf("stale delete after concurrent edit: %v", err)
		}
		return
	}

	root := t.TempDir()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	image, err := os.ReadFile(exe)
	if err != nil {
		t.Fatal(err)
	}
	type instance struct {
		cmd *exec.Cmd
		in  io.WriteCloser
		out *bufio.Scanner
	}
	start := func(role string) instance {
		dir := filepath.Join(root, role)
		if err := os.Mkdir(dir, 0700); err != nil {
			t.Fatal(err)
		}
		binary := filepath.Join(dir, filepath.Base(exe))
		if err := os.WriteFile(binary, image, 0700); err != nil {
			t.Fatal(err)
		}
		ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
		t.Cleanup(cancel)
		cmd := exec.CommandContext(ctx, binary, "-test.run=^TestSharedStoreTwoInstances$")
		cmd.Dir, cmd.Stderr = dir, os.Stderr
		cmd.Env = append(os.Environ(), "HOME="+root, "USERPROFILE="+root, "APPDATA="+root, "XDG_CONFIG_HOME="+root, "LITEREDIS_STORE_INSTANCE="+role)
		in, err := cmd.StdinPipe()
		if err != nil {
			t.Fatal(err)
		}
		out, err := cmd.StdoutPipe()
		if err != nil {
			t.Fatal(err)
		}
		if err := cmd.Start(); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			if cmd.ProcessState == nil {
				cancel()
				_ = cmd.Wait()
			}
		})
		return instance{cmd, in, bufio.NewScanner(out)}
	}
	receive := func(p instance) string {
		if !p.out.Scan() {
			t.Fatalf("instance exited: %v", p.out.Err())
		}
		return p.out.Text()
	}
	resume := func(p instance) {
		if _, err := fmt.Fprintln(p.in, "go"); err != nil {
			t.Fatal(err)
		}
	}
	// Start with a real legacy store and two processes crossing the first
	// read barrier together. Both must see the migrated source, not defaults.
	t.Setenv("HOME", root)
	t.Setenv("USERPROFILE", root)
	t.Setenv("APPDATA", root)
	t.Setenv("XDG_CONFIG_HOME", root)
	legacy, err := os.UserConfigDir()
	if err != nil || !strings.HasPrefix(legacy+string(os.PathSeparator), root+string(os.PathSeparator)) {
		t.Fatal("legacy path not isolated", err)
	}
	old := configPath
	configPath = filepath.Join(legacy, "LiteRedis", "connections.json")
	t.Cleanup(func() { configPath = old })
	if err := os.MkdirAll(filepath.Dir(configPath), 0700); err != nil {
		t.Fatal(err)
	}
	if _, err := SaveConnection(ConnectionConfig{Name: "shared"}); err != nil {
		t.Fatal(err)
	}
	deleted, err := SaveConnection(ConnectionConfig{Name: "delete"})
	if err != nil {
		t.Fatal(err)
	}
	legacyFile := configPath
	a, b := start("installed"), start("portable")
	if receive(a) != "ready" || receive(b) != "ready" {
		t.Fatal("migration processes did not start")
	}
	resume(a)
	resume(b)
	path := receive(a)
	if path != receive(b) || path != filepath.Join(root, ".literedis", "config", "connections.json") {
		t.Fatalf("not using the same isolated store: %s", path)
	}
	configPath = path
	resume(a)
	resume(b)
	if receive(a) != "loaded" || receive(b) != "loaded" {
		t.Fatal("failed to load common versions")
	}
	resume(a)
	resume(b)
	left, right := receive(a), receive(b)
	if left+right != "truefalse" && left+right != "falsetrue" {
		t.Fatalf("expected one automatic release dialog: %s / %s", left, right)
	}
	resume(a)
	resume(b)
	left, right = receive(a), receive(b)
	if left+right != "truefalse" && left+right != "falsetrue" {
		t.Fatalf("expected one winner: %s / %s", left, right)
	}
	if err := DeleteConnection(deleted.ID, deleted.UpdatedAt); err != nil {
		t.Fatal(err)
	}
	for _, p := range []instance{a, b} {
		resume(p)
		for p.out.Scan() {
			t.Log(p.out.Text())
		}
		if err := p.cmd.Wait(); err != nil {
			t.Fatal(err)
		}
	}
	list, err := ListConnections()
	if err != nil || len(list) != 3 || !strings.HasSuffix(list[0].Name, "-edited") || list[1].Name == list[2].Name {
		t.Fatalf("lost edit or revived deleted record: %+v, %v", list, err)
	}
	configPath = legacyFile
	if original, err := ListConnections(); err != nil || len(original) != 2 || original[0].Name != "shared" {
		t.Fatal("post-migration saves changed the legacy store", err)
	}
	configPath = path
	holder := start("holder")
	if receive(holder) != "ready" {
		t.Fatal("lock holder did not start")
	}
	resume(holder)
	if receive(holder) != path {
		t.Fatal("different lock path")
	}
	resume(holder)
	if receive(holder) != "locked" {
		t.Fatal("lock not acquired")
	}
	if _, err := ListConnections(); err == nil || !strings.Contains(err.Error(), "busy") {
		t.Fatalf("expected busy timeout: %v", err)
	}
	if err := holder.cmd.Process.Kill(); err != nil {
		t.Fatal(err)
	}
	_ = holder.cmd.Wait()
	if err := AppendCommandHistory("PING"); err != nil {
		t.Fatalf("lock not released on crash: %v", err)
	}
}

func TestSharedSSHAndSettingsRejectOldForms(t *testing.T) {
	useTestConfigPath(t)
	profile, err := SaveSSHProfile(SSHProfile{Name: "one", SSH: testSSHConfig()})
	if err != nil {
		t.Fatal(err)
	}
	updated, err := SaveSSHProfile(profile)
	if err != nil {
		t.Fatal(err)
	}
	if err := DeleteSSHProfile(profile.ID, profile.UpdatedAt); err != errStaleConfig {
		t.Fatalf("stale delete of SSH profile: %v", err)
	}
	if _, err := SaveSSHProfile(profile); err != errStaleConfig {
		t.Fatalf("old SSH account: %v", err)
	}
	if err := DeleteSSHProfile(updated.ID, updated.UpdatedAt); err != nil {
		t.Fatal(err)
	}
	if _, err := SaveSSHProfile(profile); err != errStaleConfig {
		t.Fatalf("deleted SSH account: %v", err)
	}
	if err := AppendCommandHistory("PING"); err != nil {
		t.Fatal(err)
	}
	settings, err := GetSettings()
	if err != nil {
		t.Fatal(err)
	}
	if err := AppendCommandHistory("INFO"); err != nil {
		t.Fatal(err)
	}
	if err := SaveSettings(settings); err != nil {
		t.Fatal(err)
	}
	if err := SaveSettings(settings); err != errStaleConfig {
		t.Fatalf("old settings: %v", err)
	}
	if history := GetCommandHistory(); len(history) != 2 || history[0] != "INFO" {
		t.Fatalf("settings overwrote history: %v", history)
	}
}

func TestSharedTunnelChangeInvalidatesOnlyLinkedConnectionVersions(t *testing.T) {
	useTestConfigPath(t)
	profile, err := SaveSSHProfile(SSHProfile{Name: "jump", SSH: testSSHConfig()})
	if err != nil {
		t.Fatal(err)
	}
	linked, err := SaveConnection(ConnectionConfig{Name: "linked", SSHEnabled: true, SSHProfileID: profile.ID})
	if err != nil {
		t.Fatal(err)
	}
	direct, err := SaveConnection(ConnectionConfig{Name: "direct"})
	if err != nil {
		t.Fatal(err)
	}
	profile.Name = "renamed"
	profile, err = SaveSSHProfile(profile)
	if err != nil {
		t.Fatal(err)
	}
	if current, err := GetConnection(linked.ID); err != nil || current == nil || !current.UpdatedAt.Equal(linked.UpdatedAt) {
		t.Fatal("account rename invalidated unchanged tunnel")
	}
	profile.SSH.Host = "other.example.org"
	if _, err := SaveSSHProfile(profile); err != nil {
		t.Fatal(err)
	}
	if _, err := SaveConnection(linked); err != errStaleConfig {
		t.Fatalf("accepted old tunnel snapshot: %v", err)
	}
	if _, err := SaveConnection(direct); err != nil {
		t.Fatal(err)
	}
}

func TestSharedStoreConcurrentProcesses(t *testing.T) {
	const perProcess = 12
	if os.Getenv("LITEREDIS_TEST_WRITER") == "child" {
		configPath = os.Getenv("LITEREDIS_TEST_STORE")
		for i := 0; i < perProcess; i++ {
			if err := AppendCommandHistory(fmt.Sprintf("PING %d", i)); err != nil {
				t.Fatal(err)
			}
		}
		return
	}
	path := useTestConfigPath(t)
	dir := filepath.Dir(path)
	cmd := exec.Command(os.Args[0], "-test.run=^TestSharedStoreConcurrentProcesses$")
	cmd.Env = append(os.Environ(), "HOME="+dir, "USERPROFILE="+dir, "XDG_CONFIG_HOME="+dir, "APPDATA="+dir,
		"LITEREDIS_TEST_WRITER=child", "LITEREDIS_TEST_STORE="+path)
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < perProcess; i++ {
		if _, err := SaveConnection(ConnectionConfig{Name: fmt.Sprintf("conn-%d", i), Host: "localhost"}); err != nil {
			t.Error(err)
			break
		}
	}
	if err := cmd.Wait(); err != nil {
		t.Fatal(err)
	}
	list, err := ListConnections()
	if err != nil || len(list) != perProcess || len(GetCommandHistory()) != perProcess {
		t.Fatalf("lost concurrent updates: %d connections, %d commands, %v", len(list), len(GetCommandHistory()), err)
	}
}
