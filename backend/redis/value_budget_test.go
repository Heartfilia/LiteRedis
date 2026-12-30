package redis

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
	"github.com/alicebob/miniredis/v2/server"
	"github.com/redis/go-redis/v9"
)

func TestValueSearchEnvironmentLimits(t *testing.T) {
	for env, want := range map[string]ValueSearchLimits{
		"development": {1000, 16, 80 * time.Millisecond, 128 << 10, 32 << 20},
		"staging":     {500, 10, 150 * time.Millisecond, 128 << 10, 16 << 20},
		"":            {500, 10, 150 * time.Millisecond, 128 << 10, 16 << 20},
		"production":  {100, 5, 300 * time.Millisecond, 64 << 10, 5 << 20},
	} {
		if got := ValueLimits(env); got != want {
			t.Fatalf("%q: %+v", env, got)
		}
		req := ValueSearchRequest{ID: "limits", Environment: env, Query: "ok"}
		for i := 0; i <= want.Batch; i++ {
			req.Keys = append(req.Keys, ValueSearchKey{fmt.Sprint(i), "string"})
			if req.Valid() != (i < want.Batch) {
				t.Fatalf("%q batch of %d", env, i+1)
			}
		}
	}
}

func TestSearchMeterCountsBinaryMissAndCollection(t *testing.T) {
	ctx := t.Context()
	mini := miniredis.RunT(t)
	data := strings.Repeat("x", 8192)
	mini.Set("s", data)
	mini.Set("b", data+"\x00")
	mini.HSet("h", "field", data)
	mini.Set("large", strings.Repeat("x", (64<<10)+1))
	client := redis.NewClient(&redis.Options{Addr: mini.Addr(), MaxRetries: -1})
	defer client.Close()
	m := NewSearchMeter(ctx, client, 1<<20)
	keys := []ValueSearchKey{{"s", "string"}, {"b", "string"}, {"h", "hash"}, {"large", "string"}}
	r := SearchLoadedValues(ctx, client, ValueSearchRequest{Environment: "production", ID: "mixed", Query: "needle", Keys: keys})
	if len(r.Rows) != len(keys) || r.Code != "" {
		t.Fatal(r)
	}
	for i, want := range []string{"miss", "binary", "miss", "limit"} {
		if r.Rows[i].State != want {
			t.Fatal(r.Rows)
		}
	}
	if n, failure := m.Stats(); n <= int64(3*len(data)) || n >= int64(4*len(data)) || failure != "" {
		t.Fatal(n, failure)
	}
}

func TestSearchMeterClusterSharesBudget(t *testing.T) {
	first, second := miniredis.RunT(t), miniredis.RunT(t)
	first.Set("bar", strings.Repeat("a", 24000))
	second.Set("foo", strings.Repeat("b", 24000))
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	cluster := redis.NewClusterClient(&redis.ClusterOptions{
		Addrs: []string{first.Addr(), second.Addr()}, MaxRetries: -1, MaxRedirects: -1,
		ClusterSlots: func(context.Context) ([]redis.ClusterSlot, error) {
			return []redis.ClusterSlot{
				{Start: 0, End: 8191, Nodes: []redis.ClusterNode{{Addr: first.Addr()}}},
				{Start: 8192, End: 16383, Nodes: []redis.ClusterNode{{Addr: second.Addr()}}},
			}, nil
		},
	})
	defer cluster.Close()
	m := NewSearchMeter(ctx, cluster, 40000)
	r := SearchLoadedValues(ctx, cluster, ValueSearchRequest{ID: "cluster", Query: "a", Keys: []ValueSearchKey{{"bar", "string"}, {"foo", "string"}}})
	if n, failure := m.Stats(); n != 40000 || failure != "budget" || r.Rows != nil || ctx.Err() != nil || first.CommandCount() == 0 || second.CommandCount() == 0 {
		t.Fatal(n, failure, r, ctx.Err(), first.CommandCount(), second.CommandCount())
	}
}

func TestSearchMeterShortReadsShareLastBytes(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	m := &SearchMeter{ctx: ctx, limit: 11}
	m.ready = sync.NewCond(&m.mu)
	read := make(chan int, 2)
	for _, data := range []string{"hello", "world!"} {
		in, out := net.Pipe()
		defer in.Close()
		defer out.Close()
		c := &searchConn{Conn: in, meter: m}
		go func() { _, _ = io.WriteString(out, data) }()
		go func() {
			n, _ := c.Read(make([]byte, 64))
			read <- n
		}()
	}
	for range 2 {
		select {
		case n := <-read:
			if n != 5 && n != 6 {
				t.Fatal(n)
			}
		case <-ctx.Done():
			t.Fatal("short read did not release the remaining budget")
		}
	}
	if n, failure := m.Stats(); n != 11 || failure != "" {
		t.Fatal("exact fit", n, failure)
	}
	// A collection might still need a final TYPE check even though the
	// previous response fit. No command can reach Redis past this point.
	if !errors.Is(m.check(), errSearchBudget) {
		t.Fatal("allowed a new command")
	}
	if _, failure := m.Stats(); failure != "budget" {
		t.Fatal("missing budget interruption")
	}
}

func TestSearchMeterStopsOnTransportErrors(t *testing.T) {
	for _, code := range []string{"failed", "timeout", "cancel"} {
		t.Run(code, func(t *testing.T) {
			mini := miniredis.RunT(t)
			mini.Set("key", "test")
			blocked, unblock := make(chan struct{}), make(chan struct{})
			defer close(unblock)
			mini.Server().SetPreHook(func(peer *server.Peer, cmd string, args ...string) bool {
				if cmd != "GETRANGE" {
					return false
				}
				close(blocked)
				if code != "failed" {
					<-unblock
				}
				peer.Close()
				return true
			})
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			timeout := 5 * time.Second
			if code == "timeout" {
				timeout = 200 * time.Millisecond
			}
			client := redis.NewClient(&redis.Options{Addr: mini.Addr(), MaxRetries: -1, ReadTimeout: timeout})
			defer client.Close()
			m := NewSearchMeter(ctx, client, 1<<20)
			done := make(chan ValueSearchResult, 1)
			go func() {
				done <- SearchLoadedValues(ctx, client, ValueSearchRequest{ID: "bad", Query: "t", Keys: []ValueSearchKey{{"key", "string"}}})
			}()
			select {
			case <-blocked:
				if code == "cancel" {
					cancel()
				}
			case <-time.After(2 * time.Second):
				t.Fatal("never received GETRANGE")
			}
			select {
			case result := <-done:
				n, failure := m.Stats()
				if n <= 0 || result.Rows != nil || result.Code == "" || (code == "cancel" && result.Code != "stopped") || (code != "cancel" && failure != code) {
					t.Fatal(n, failure, result)
				}
				if client.Ping(t.Context()).Err() == nil || mini.TotalConnectionCount() != 1 {
					t.Fatal("unexpected retry")
				}
			case <-time.After(2 * time.Second):
				t.Fatal("did not interrupt the response")
			}
		})
	}
}
