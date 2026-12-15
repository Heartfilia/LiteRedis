package main

import (
	"context"
	"strings"
	"testing"
	"time"
)

func TestReadKeyForCompareUsesExplicitDB(t *testing.T) {
	a, mini := connectedWriteTestApp(t)
	mini.DB(4).Set("k", "workspace")
	mini.DB(6).Set("k", `{"n":9007199254740993}`)
	mini.DB(6).SetTTL("k", time.Minute)
	mini.DB(6).HSet("hash", "", "")
	mini.DB(6).HSet("hash", "a", "2")
	mini.DB(6).Set("short", "still here")
	mini.DB(6).SetTTL("short", 850*time.Millisecond)
	s, err := a.ReadKeyForCompare("test", 6, "k")
	if err != nil || s.State != "ok" || s.TTL != 60 || s.Type != "string" || len(s.Rows) != 1 || s.Rows[0][1] != `{"n":9007199254740993}` {
		t.Fatalf("snapshot: %+v, %v", s, err)
	}
	h, err := a.ReadKeyForCompare("test", 6, "hash")
	if err != nil || h.State != "ok" || h.TTL != -1 || len(h.Rows) != 2 || h.Rows[0][0] != "" || h.Rows[1][1] != "2" {
		t.Fatalf("hash: %+v, %v", h, err)
	}
	short, err := a.ReadKeyForCompare("test", 6, "short")
	if err != nil || short.State != "ok" || short.TTL != 0 || len(short.Rows) != 1 || short.Rows[0][1] != "still here" {
		t.Fatalf("sub-second TTL: %+v, %v", short, err)
	}
	if db, err := a.GetConnectionDB("test"); err != nil || db != 4 || mini.DB(6).TTL("k") != time.Minute {
		t.Fatalf("changed DB or TTL: %v %v", db, err)
	}
}

func TestReadKeyForCompareRejectsPartialResults(t *testing.T) {
	a, mini := connectedWriteTestApp(t)
	mini.DB(0).Set("large", strings.Repeat("X", 1<<20))
	mini.DB(0).HSet("binary", "a", "\xff")
	mini.DB(0).HSet("binary", "b", "valid")
	for key, want := range map[string]string{"large": "limit", "binary": "binary", "missing": "missing"} {
		s, err := a.ReadKeyForCompare("test", 0, key)
		if err != nil || s.State != want || len(s.Rows) != 0 {
			t.Fatalf("%s: %s %d rows %v", key, s.State, len(s.Rows), err)
		}
	}
	for _, db := range []int{-1, 4096} {
		if _, err := a.ReadKeyForCompare("test", db, "k"); err == nil {
			t.Fatalf("accepted DB %d", db)
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	a.ctx = ctx
	if _, err := a.ReadKeyForCompare("test", 0, "k"); err == nil {
		t.Fatal("ignored cancellation")
	}
}
