package main

import (
	"context"
	"fmt"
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
	"github.com/alicebob/miniredis/v2/server"
)

func TestValueSearchCancelOnlyMatchingBatch(t *testing.T) {
	app := &App{}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	app.valueSearch.id, app.valueSearch.cancel = "current", cancel
	app.CancelValueSearch("old")
	app.CancelValueSearch("")
	if ctx.Err() != nil {
		t.Fatal("stale cancel stopped a new search")
	}
	app.CancelValueSearch("current")
	if ctx.Err() != context.Canceled {
		t.Fatal("search was not cancelled")
	}
}

func TestValueSearchBackoffAndRecovery(t *testing.T) {
	ms := time.Millisecond
	for _, base := range []time.Duration{80 * ms, 150 * ms, 300 * ms} {
		delay := searchDelay(base, base, 300*ms)
		if delay != 2*base || searchDelay(base, base, time.Second) != 4*base {
			t.Fatal("slow batch", base, delay)
		}
		for range 6 {
			delay = searchDelay(base, delay, time.Second)
		}
		if delay != 2*time.Second || searchDelay(base, delay, 200*ms) != delay {
			t.Fatal("delay cap", delay)
		}
		for range 6 {
			delay = searchDelay(base, delay, 100*ms)
		}
		if delay != base {
			t.Fatal("did not return to baseline", base, delay)
		}
	}
}

// Config paths are cached process-wide. Exercise the public API against a
// saved read-only production profile in a dedicated, temporary home.
func TestValueSearchProductionBudget(t *testing.T) {
	root := os.Getenv("LITEREDIS_TEST_SEARCH_HOME")
	if root == "" {
		root = t.TempDir()
		exe, err := os.Executable()
		if err != nil {
			t.Fatal(err)
		}
		ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
		defer cancel()
		cmd := exec.CommandContext(ctx, exe, "-test.run=^TestValueSearchProductionBudget$", "-test.v")
		cmd.Env = append(os.Environ(), "HOME="+root, "USERPROFILE="+root, "LITEREDIS_TEST_SEARCH_HOME="+root)
		output, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("isolated production search: %v\n%s", err, output)
		}
		t.Logf("%s", output)
		return
	}
	if config.ConfigPath() != filepath.Join(root, ".literedis", "config", "connections.json") {
		t.Fatal("search configuration is not isolated")
	}
	mini := miniredis.RunT(t)
	port, _ := strconv.Atoi(mini.Port())
	cfg, err := config.SaveConnection(config.ConnectionConfig{Name: "budget", Host: mini.Host(), Port: port, Environment: "production", ReadOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	app := NewApp()
	app.ctx = t.Context()
	if err := app.manager.Connect(cfg); err != nil {
		t.Fatal(err)
	}
	defer app.manager.DisconnectAll()
	send := func(req redisbackend.ValueSearchRequest) redisbackend.ValueSearchResult {
		return app.SearchLoadedValues(cfg.ID, 0, cfg.UpdatedAt.Format(time.RFC3339Nano), req)
	}
	const budget = 5 << 20
	keys := make([]redisbackend.ValueSearchKey, 100)
	data := strings.Repeat("x", 64<<10)
	for i := range keys {
		keys[i] = redisbackend.ValueSearchKey{Name: fmt.Sprintf("data:%03d", i), Type: "string"}
		mini.Set(keys[i].Name, data)
	}
	req := redisbackend.ValueSearchRequest{ID: "budget", Query: "absent", Keys: keys[:5], Total: len(keys), Environment: cfg.Environment}
	reject := func(r redisbackend.ValueSearchRequest, code string) {
		t.Helper()
		count := mini.CommandCount()
		if got := send(r); got.Code != code || got.Rows != nil || mini.CommandCount() != count {
			t.Fatal("expected rejection before Redis", code, got)
		}
	}
	reject(req, "confirmation_required")
	req.Confirmed = true
	bad := req
	bad.Environment = "development"
	reject(bad, "target_changed")
	bad = req
	bad.Keys = keys[:6]
	reject(bad, "invalid")
	bad = req
	bad.Total++
	reject(bad, "invalid")
	bad = req
	bad.Offset = 5
	reject(bad, "invalid")
	var last int64
	for {
		req.Keys = keys[req.Offset : req.Offset+5]
		result := send(req)
		if result.Code == "budget" {
			if result.ReadBytes != budget || result.Rows != nil || req.Offset != 75 {
				t.Fatal("unexpected cutoff", req.Offset, result)
			}
			t.Logf("100 x 64 KiB, complete=%d, last complete bytes=%d, cutoff=%d", req.Offset, last, result.ReadBytes)
			reject(req, "invalid")
			break
		}
		if len(result.Rows) != 5 || result.Code != "" || result.DelayMS < 300 || result.ReadBytes <= last+5*int64(len(data)) || req.Offset >= 75 {
			t.Fatal(req.Offset, result)
		}
		for _, row := range result.Rows {
			if row.State != "miss" {
				t.Fatal(row)
			}
		}
		last = result.ReadBytes
		if req.Offset == 0 {
			reject(req, "invalid")
			bad = req
			bad.Offset = 10
			reject(bad, "invalid")
			bad.Offset, bad.Total = 5, 99
			reject(bad, "invalid")
		}
		req.Offset += 5
	}
	// Force one slow reply, then immediately request the next batch without
	// waiting on the frontend. The backend must enforce the delay itself.
	mini.Server().SetPreHook(func(_ *server.Peer, cmd string, args ...string) bool {
		if cmd == "GETRANGE" {
			time.Sleep(320 * time.Millisecond)
		}
		return false
	})
	req.ID, req.Total, req.Offset, req.Keys = "slow", 3, 0, keys[:1]
	first := send(req)
	if first.Code != "" || first.DelayMS < 600 || first.ReadBytes >= budget {
		t.Fatal(first)
	}
	mini.Server().SetPreHook(nil)
	req.Offset, req.Keys = 1, keys[1:2]
	start := time.Now()
	second := send(req)
	if second.Code != "" || time.Since(start) < time.Duration(first.DelayMS-20)*time.Millisecond || second.ReadBytes <= first.ReadBytes {
		t.Fatal(first, second, time.Since(start))
	}
	t.Logf("slow batch interval=%d ms, next batch interval=%d ms", first.DelayMS, second.DelayMS)
	app.CancelValueSearch(req.ID)
	req.Offset = 2
	reject(req, "invalid")
	mini.Server().SetPreHook(func(peer *server.Peer, cmd string, args ...string) bool {
		if cmd == "GETRANGE" {
			peer.Close()
			return true
		}
		return false
	})
	req.ID, req.Offset = "interrupted", 0
	if r := send(req); r.Code != "failed" || r.Rows != nil || r.ReadBytes == 0 {
		t.Fatal("expected partial response to be discarded", r)
	}
	req.Offset++
	reject(req, "invalid")
	shared, err := app.manager.GetClient(cfg.ID)
	if err != nil || shared.Ping(t.Context()).Err() != nil {
		t.Fatal("search damaged the browsing client", err)
	}
}
