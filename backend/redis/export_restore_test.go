package redis

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"LiteRedis/backend/config"
	"github.com/redis/go-redis/v9"
)

func TestShortTTLNeverOverwritesOrBecomesPersistent(t *testing.T) {
	ctx := context.Background()
	src, dst := testRedisClient(t), testRedisClient(t)
	if err := src.Set(ctx, "short", "new", 900*time.Millisecond).Err(); err != nil {
		t.Fatal(err)
	}
	if err := src.Set(ctx, "saved", "ok", 0).Err(); err != nil {
		t.Fatal(err)
	}
	if err := dst.Set(ctx, "short", "original", time.Hour).Err(); err != nil {
		t.Fatal(err)
	}
	entry, err := ReadKeyForExport(ctx, src, "short")
	if err != nil || entry.TTL != 0 || entry.String != "new" {
		t.Fatalf("short TTL read: %+v %v", entry, err)
	}
	dst.AddHook(exportCommandHook{before: func(cmd redis.Cmder) error {
		if cmd.Name() == "eval" {
			t.Fatal("short TTL should not send a write")
		}
		return nil
	}})
	for _, data := range []string{
		`[{"key":"short","ttl":0,"type":"string","string":"new"}]`,
		binaryExportEnvelope(`{"key":{"encoding":"utf8","data":"short"},"type":"string","ttl":0,"string":{"encoding":"utf8","data":"new"}}`),
	} {
		entries, err := ParseExportJSON([]byte(data))
		if err != nil || len(entries) != 1 {
			t.Fatalf("parse ttl:0: %v", err)
		}
		if written, err := WriteExportedKey(ctx, dst, entries[0], true); written || err != nil {
			t.Fatalf("unexpected write: %v %v", written, err)
		}
	}
	if dst.Get(ctx, "short").Val() != "original" || dst.TTL(ctx, "short").Val() != time.Hour {
		t.Fatal("overwriting import changed original or TTL")
	}
	if strings.Contains(FormatExportCommands([]config.ExportedKey{entry}), "short") {
		t.Fatal("formatter emitted an expiring key as permanent")
	}
	for _, format := range []string{"commands", "json"} {
		var buf bytes.Buffer
		var steps []bool
		err := ExportKeysWithOptions(ctx, src, []string{"short", "saved"}, format, &buf, 0, ExportOptions{
			OnKey: func(_ string, written bool) { steps = append(steps, written) },
		})
		if err != nil || !reflect.DeepEqual(steps, []bool{false, true}) || strings.Contains(buf.String(), "short") || !strings.Contains(buf.String(), "saved") {
			t.Fatalf("%s export: %v %v %q", format, steps, err, buf.String())
		}
		if format == "json" {
			if entries, err := ParseExportJSON(buf.Bytes()); err != nil || len(entries) != 1 {
				t.Fatalf("filtered JSON: %v", err)
			}
		}
	}
}

func TestExportRestoreCheckSinglePass(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)
	if err := client.Set(ctx, "big", strings.Repeat("v", ImportMaxKeyBytes), 0).Err(); err != nil {
		t.Fatal(err)
	}
	if err := client.Set(ctx, "small", "v", 0).Err(); err != nil {
		t.Fatal(err)
	}
	reads := 0
	client.AddHook(exportCommandHook{before: func(cmd redis.Cmder) error {
		if cmd.Name() == "getrange" && cmd.Args()[1] == "big" {
			reads++
		}
		return nil
	}})
	var buf bytes.Buffer
	var steps []bool
	questions := 0
	err := ExportKeysWithOptions(ctx, client, []string{"big", "small", "small"}, "json", &buf, 0, ExportOptions{
		ChooseRestorableOnly: func(key string) (bool, error) {
			questions++
			if key != "big" {
				t.Fatalf("first incompatible key = %q", key)
			}
			return true, nil
		},
		OnKey: func(_ string, written bool) { steps = append(steps, written) },
	})
	if err != nil || questions != 1 || reads != ImportMaxKeyBytes/exportStringChunk || !reflect.DeepEqual(steps, []bool{false, true, false}) {
		t.Fatalf("reads=%d questions=%d steps=%v err=%v", reads, questions, steps, err)
	}
	entries, err := ParseExportJSON(buf.Bytes())
	if err != nil || len(entries) != 1 || entries[0].Key != "small" {
		t.Fatalf("filtered JSON: %v %v", entries, err)
	}
	buf.Reset()
	err = ExportKeysWithOptions(ctx, client, []string{"small", "small"}, "json", &buf, 0, ExportOptions{
		ChooseRestorableOnly: func(string) (bool, error) { return false, nil },
	})
	if err != nil || strings.Count(buf.String(), `"small"`) != 2 {
		t.Fatalf("explicit full export: %q %v", buf.String(), err)
	}
}

func TestRestoreCheckNodeBudgetMatchesWire(t *testing.T) {
	client := testRedisClient(t)
	for _, key := range seedExportTypes(t, client) {
		entry, err := ReadKeyForExport(context.Background(), client, key)
		if err != nil {
			t.Fatal(err)
		}
		data, err := FormatExportJSON([]config.ExportedKey{entry})
		if err != nil {
			t.Fatal(err)
		}
		nodes := exportJSONKeyNodes(entry) + 4
		if err := validateExportJSONValue(json.NewDecoder(bytes.NewReader(data)), 0, &nodes); err != nil || nodes != 0 {
			t.Fatalf("%s node count mismatch: %d %v", key, nodes, err)
		}
	}
	check := newExportRestoreCheck(func(string) (bool, error) { return true, nil })
	check.remaining = 9
	for _, entry := range []config.ExportedKey{
		{Key: "long", Type: "list", TTL: -1, List: []string{"one"}},
		{Key: "many", Type: "list", TTL: -1, List: make([]string, ImportMaxKeyItems+1)},
	} {
		if skip, err := check.skip(entry); !skip || err != nil || check.remaining != 9 {
			t.Fatalf("budget consumed on skip: %v %v %d", skip, err, check.remaining)
		}
	}
	if skip, err := check.skip(config.ExportedKey{Key: "fits", Type: "string", TTL: -1}); skip || err != nil || check.remaining != 0 {
		t.Fatalf("exact budget rejected: %v %v %d", skip, err, check.remaining)
	}
}

func TestRestoreCheckCancelOrAllSkippedPreservesFile(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)
	client.Set(ctx, "small", "v", 0)
	client.Set(ctx, "short", "v", time.Millisecond)
	path := filepath.Join(t.TempDir(), "old.json")
	if err := os.WriteFile(path, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, keys := range [][]string{{"small", "small"}, {"short"}} {
		err := config.AtomicWriteStream(path, 0600, func(w io.Writer) error {
			return ExportKeysWithOptions(ctx, client, keys, "json", w, 0, ExportOptions{
				ChooseRestorableOnly: func(string) (bool, error) { return false, context.Canceled },
			})
		})
		if err == nil || (keys[0] == "small" && !errors.Is(err, context.Canceled)) {
			t.Fatalf("%v: missing cancel or all-skipped error: %v", keys, err)
		}
		if data, err := os.ReadFile(path); err != nil || string(data) != "original" {
			t.Fatalf("target replaced: %q %v", data, err)
		}
	}
}
