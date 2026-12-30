package main

import (
	"bufio"
	"context"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"LiteRedis/backend/config"
	redisbackend "LiteRedis/backend/redis"
	"github.com/alicebob/miniredis/v2"
)

// Exercise the actual App methods in two processes with a single isolated
// user home. Only the parent starts a Redis test double. No WebView here.
func TestSharedAppSessions(t *testing.T) {
	if role := os.Getenv("LITEREDIS_TEST_SESSION"); role != "" {
		runSharedSession(t, role)
		return
	}
	mini := miniredis.RunT(t)
	root := t.TempDir()
	dir := filepath.Join(root, ".literedis", "config")
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "api_token"), []byte(strings.Repeat("a", 32)), 0600); err != nil {
		t.Fatal(err)
	}
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	image, err := os.ReadFile(exe)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
	defer cancel()
	start := func(role string, port int) (*exec.Cmd, func(string), func() string) {
		t.Helper()
		dir := filepath.Join(root, role)
		if err := os.Mkdir(dir, 0700); err != nil {
			t.Fatal(err)
		}
		bin := filepath.Join(dir, filepath.Base(exe))
		if err := os.WriteFile(bin, image, 0700); err != nil {
			t.Fatal(err)
		}
		cmd := exec.CommandContext(ctx, bin, "-test.run=^TestSharedAppSessions$")
		cmd.Dir, cmd.Stderr = dir, os.Stderr
		cmd.Env = append(os.Environ(), "HOME="+root, "USERPROFILE="+root, "APPDATA="+root, "XDG_CONFIG_HOME="+root,
			"LITEREDIS_TEST_SESSION="+role, "LITEREDIS_TEST_ROOT="+root, "LITEREDIS_TEST_MINI="+mini.Addr(),
			"LITEREDIS_TEST_API="+strconv.Itoa(port))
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
		scanner := bufio.NewScanner(out)
		return cmd, func(msg string) {
				if _, err := fmt.Fprintln(in, msg); err != nil {
					t.Fatal(err)
				}
			}, func() string {
				if !scanner.Scan() {
					t.Fatalf("%s stopped unexpectedly: %v", role, scanner.Err())
				}
				return scanner.Text()
			}
	}
	a, send, receive := start("installed", 0)
	port, err := strconv.Atoi(receive())
	if err != nil || port <= 0 {
		t.Fatal("installed API did not start", err)
	}
	b, _, recvB := start("portable", port)
	if got := recvB(); got != "updated" {
		t.Fatalf("portable update: %s", got)
	}
	if err := b.Wait(); err != nil {
		t.Fatal(err)
	}
	send("refresh")
	if got := receive(); got != "verified" {
		t.Fatalf("installed refresh: %s", got)
	}
	if err := a.Wait(); err != nil {
		t.Fatal(err)
	}
}

func runSharedSession(t *testing.T, role string) {
	root := os.Getenv("LITEREDIS_TEST_ROOT")
	if root == "" || config.ConfigPath() != filepath.Join(root, ".literedis", "config", "connections.json") {
		t.Fatal("shared config is not isolated")
	}
	app := NewApp()
	if app.apiServer.Token() != strings.Repeat("a", 32) {
		t.Fatal("local API did not load the shared token")
	}
	app.ctx = context.Background()
	defer app.manager.DisconnectAll()
	defer app.apiServer.Stop()
	addr := os.Getenv("LITEREDIS_TEST_MINI")
	host, portText, err := net.SplitHostPort(addr)
	if err != nil || !net.ParseIP(host).IsLoopback() {
		t.Fatal("expected loopback miniredis")
	}
	port, err := strconv.Atoi(portText)
	if err != nil {
		t.Fatal(err)
	}
	if role == "installed" {
		if r := app.SaveConnection(config.ConnectionConfig{Name: "shared", Host: host, Port: port}); !r.Success {
			t.Fatal(r.Message)
		}
	}
	list, err := app.ListConnections()
	if err != nil || len(list) != 1 || list[0].Host != host || list[0].Port != port {
		t.Fatal("missing shared connection", err)
	}
	cfg := list[0]
	version := cfg.UpdatedAt.Format(time.RFC3339Nano)
	if result := app.Connect(cfg.ID, version, -1); !result.Success {
		t.Fatal(result.Message)
	}
	if role == "portable" {
		ownerPort, err := strconv.Atoi(os.Getenv("LITEREDIS_TEST_API"))
		if err != nil || app.apiServer.Start(ownerPort) == nil || app.GetLocalAPIInfo().Running {
			t.Fatal("portable instance took the installed instance's port")
		}
		if !app.SelectDB(cfg.ID, 5).Success {
			t.Fatal("portable SELECT failed")
		}
		cfg.Name, cfg.ReadOnly = "renamed", true
		if result := app.SaveConnection(cfg); !result.Success || result.Disconnected {
			t.Fatal("metadata change disconnected portable instance")
		}
		if db, err := app.GetConnectionDB(cfg.ID); err != nil || db != 5 {
			t.Fatal("lost portable DB")
		}
		fmt.Println("updated")
		return
	}
	app.Disconnect(cfg.ID)
	if result := app.Connect(cfg.ID, version, 2); !result.Success || result.InitDB != 2 || app.apiServer.Start(0) != nil {
		t.Fatal("installed setup failed")
	}
	// A multi-select prefix dialog captures the DB and version when it opens.
	for _, key := range []string{"orders:1", "users:2", "test:users:2"} {
		if r := app.CreateKey(cfg.ID, config.CreateKeyRequest{Key: key, Type: "string", StringValue: key, TTL: 60}); !r.Success {
			t.Fatal(r.Message)
		}
	}
	keys := []string{"orders:1", "users:2"}
	search := redisbackend.ValueSearchRequest{ID: "loaded", Total: 1, Query: "USERS:", Keys: []redisbackend.ValueSearchKey{{Name: "users:2", Type: "string"}}}
	if r := app.SearchLoadedValues(cfg.ID, 5, version, search); r.Code != "target_changed" || r.Rows != nil {
		t.Fatal("search followed DB switch", r)
	}
	if r := app.SearchLoadedValues(cfg.ID, 2, version, search); r.Code != "" || len(r.Rows) != 1 || r.Rows[0].Match != "users:" || r.ReadBytes <= 7 {
		t.Fatal("search missed the session DB", r)
	}
	if r := app.PreviewBatchKeys(cfg.ID, keys, 5, version); r.Code != "target_changed" || r.Rows != nil {
		t.Fatal("batch preview followed DB switch", r)
	}
	if r := app.PreviewBatchKeys(cfg.ID, keys, 2, version); r.Code != "" || len(r.Rows) != 2 || r.Rows[0].TTL <= 0 {
		t.Fatal("unexpected TTL preview", r)
	}
	if r := app.BatchDeleteKeys(cfg.ID, keys, 5, version); r.Code != "target_changed" {
		t.Fatal("delete followed DB switch", r)
	}
	if r := app.BatchSetKeysTTL(cfg.ID, keys, -1, 2, version); !r.Success || r.Affected != 2 || len(r.Outcomes) != 2 {
		t.Fatal("batch PERSIST failed", r)
	}
	if r := app.PreviewRenamePrefix(cfg.ID, keys, "", "test:", "add", 5, version); r.Code != "target_changed" || r.Rows != nil {
		t.Fatal("preview followed a DB switch", r)
	}
	if r := app.PreviewRenamePrefix(cfg.ID, keys, "", "test:", "add", 2, version); r.Code != "" || len(r.Rows) != 2 || r.Rows[0].Status != "ready" || r.Rows[1].Status != "conflict" {
		t.Fatal("unexpected prefix preview", r)
	}
	if r := app.BatchRenamePrefix(cfg.ID, keys, "", "test:", "replace", 2, version); r.Code != "invalid" {
		t.Fatal("empty replacement prefix was accepted", r)
	}
	if r := app.BatchRenamePrefix(cfg.ID, keys, "", "test:", "add", 5, version); r.Code != "target_changed" {
		t.Fatal("prefix operation followed a DB switch", r)
	}
	if r := app.BatchRenamePrefix(cfg.ID, keys, "", "test:", "add", 2, version); !r.Success || r.Affected != 1 || r.Failed != 1 ||
		len(r.Outcomes) != 2 || r.Outcomes[0].Key != "orders:1" || r.Outcomes[0].Status != "success" ||
		r.Outcomes[1].Key != "users:2" || r.Outcomes[1].Status != "skipped" || r.Outcomes[1].Code != "conflict" {
		t.Fatal("expected one rename and one skipped destination", r)
	}
	if r := app.BatchRenamePrefix(cfg.ID, []string{"test:orders:1"}, "test:", "next:", "replace", 2, version); !r.Success || r.Affected != 1 {
		t.Fatal("could not replace prefix", r)
	}
	if r := app.BatchDeleteKeys(cfg.ID, []string{"next:orders:1", "gone"}, 2, version); !r.Success || r.Affected != 1 || len(r.Outcomes) != 2 || r.Outcomes[1].Status != "skipped" {
		t.Fatal("unexpected deletion outcomes", r)
	}
	file := filepath.Join(root, "import.json")
	if err := os.WriteFile(file, []byte(`[{"key":"sample","ttl":-1,"type":"string","string":"value"}]`), 0600); err != nil {
		t.Fatal(err)
	}
	result, err := app.importKeysFromFile(cfg.ID, false, 2, version, func() (string, error) {
		if !app.SelectDB(cfg.ID, 3).Success {
			t.Fatal("switch during picker failed")
		}
		return file, nil
	})
	if err != nil || result.Code != "target_changed" || len(app.ListOperationTasks()) != 0 || !app.SelectDB(cfg.ID, 2).Success {
		t.Fatal("import followed a DB switch", err, result)
	}
	owner := app.GetLocalAPIInfo()
	result, err = app.importKeysFromFile(cfg.ID, false, 2, version, func() (string, error) {
		// Let the other process change the saved policy during the picker,
		// before this process has received any window-focus refresh.
		fmt.Println(owner.Port)
		if !bufio.NewScanner(os.Stdin).Scan() {
			t.Fatal("missing refresh signal")
		}
		return file, nil
	})
	if err != nil || result.Code != "target_changed" || len(app.ListOperationTasks()) != 0 {
		t.Fatal("import missed an external protection change", err, result)
	}
	if r := app.PreviewRenamePrefix(cfg.ID, keys, "", "blocked:", "add", 2, version); r.Code != "target_changed" || r.Rows != nil {
		t.Fatal("preview missed an external protection change", r)
	}
	if r := app.BatchRenamePrefix(cfg.ID, []string{"users:2"}, "", "blocked:", "add", 2, version); r.Code != "target_changed" {
		t.Fatal("prefix operation missed an external protection change", r)
	}
	if app.BatchDeleteKeys(cfg.ID, keys, 2, version).Code != "target_changed" || app.BatchSetKeysTTL(cfg.ID, keys, 30, 2, version).Code != "target_changed" || app.PreviewBatchKeys(cfg.ID, keys, 2, version).Code != "target_changed" {
		t.Fatal("batch operation missed an external protection change")
	}
	// Start a fresh search so the persisted profile check is exercised, not
	// the duplicate-batch protection on the already completed search.
	search.ID = "stale-profile"
	if r := app.SearchLoadedValues(cfg.ID, 2, version, search); r.Code != "target_changed" || r.Rows != nil {
		t.Fatal("search reused old profile", r)
	}
	if result := app.Connect(cfg.ID, version, 2); result.Success || !result.Stale {
		t.Fatal("stale window reconnected with unseen settings")
	}
	if app.DeleteConnection(cfg.ID, version).Success {
		t.Fatal("stale window deleted a changed connection")
	}
	snapshot, err := app.SyncConnections(map[string]int{cfg.ID: cfg.DB}, map[string]string{cfg.ID: version})
	if err != nil || len(snapshot.Disconnected) != 0 || len(snapshot.Connections) != 1 || !snapshot.Connections[0].ReadOnly {
		t.Fatal("unexpected disconnect", err)
	}
	live, db, err := app.manager.GetConnectionState(cfg.ID)
	if err != nil || db != 2 || live.Name != "renamed" || !live.ReadOnly || app.ensureWritable(cfg.ID) != errReadOnly {
		t.Fatal("lost installed DB or missed read-only update")
	}
	if info := app.GetLocalAPIInfo(); !info.Running || info.Port != owner.Port || info.Token != owner.Token {
		t.Fatal("installed service changed")
	}
	search.ID = "readonly"
	if r := app.SearchLoadedValues(cfg.ID, 2, live.UpdatedAt.Format(time.RFC3339Nano), search); r.Code != "" || len(r.Rows) != 1 || r.Rows[0].State != "match" {
		t.Fatal("search failed in read-only mode", r)
	}
	fmt.Println("verified")
}
