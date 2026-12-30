package redis

import (
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/redis/go-redis/v9"
)

func TestCheckKeyPrefixesReadOnly(t *testing.T) {
	ctx, client := t.Context(), testRedisClient(t)
	for _, key := range []string{"a:1", "a:2", "b:2", "other"} {
		if err := client.Set(ctx, key, key, time.Hour).Err(); err != nil {
			t.Fatal(err)
		}
	}
	var probes []string
	client.AddHook(exportCommandHook{
		before: func(cmd redis.Cmder) error { t.Fatalf("unexpected %s", cmd.Name()); return nil },
		beforePipeline: func(cmds []redis.Cmder) error {
			for _, cmd := range cmds {
				if cmd.Name() != "exists" || len(cmd.Args()) != 2 {
					t.Fatalf("unexpected command: %v", cmd.Args())
				}
				probes = append(probes, cmd.Args()[1].(string))
			}
			return nil
		},
	})
	rows, err := CheckKeyPrefixes(ctx, client, []string{"a:1", "a:2", "a:3", "other"}, "a:", "b:")
	want := []PrefixCheck{{"a:1", "b:1", "ready"}, {"a:2", "b:2", "conflict"}, {"a:3", "b:3", "missing"}, {"other", "", "unmatched"}}
	if err != nil || !reflect.DeepEqual(rows, want) || !reflect.DeepEqual(probes, []string{"a:1", "b:1", "a:2", "b:2", "a:3", "b:3"}) {
		t.Fatalf("rows = %+v, probes = %v, err = %v", rows, probes, err)
	}
}

func TestCheckKeyPrefixesNoPartialPlan(t *testing.T) {
	client := testRedisClient(t)
	keys := make([]string, batchKeyChunk+1)
	for i := range keys {
		keys[i] = fmt.Sprint(i)
	}
	calls := 0
	client.AddHook(exportCommandHook{beforePipeline: func(cmds []redis.Cmder) error {
		calls++
		if len(cmds) > batchKeyChunk*2 {
			t.Fatal("oversized batch")
		}
		if calls == 2 {
			return errors.New("NOPERM")
		}
		return nil
	}})
	if rows, err := CheckKeyPrefixes(t.Context(), client, keys, "", "new:"); err == nil || rows != nil || calls != 2 {
		t.Fatalf("partial results: %d, calls: %d, error: %v", len(rows), calls, err)
	}
}

func TestCheckKeyPrefixesRejectsOversizedAndDuplicateSelections(t *testing.T) {
	for _, keys := range [][]string{{"a", "a"}, make([]string, ExportMaxKeys+1), {strings.Repeat("字", 2<<20)}} {
		if rows, err := CheckKeyPrefixes(t.Context(), nil, keys, "", "test:"); rows != nil || RedisErrorCode(err) != "invalid" {
			t.Fatalf("unexpected preview: %d, %v", len(rows), err)
		}
	}
}

func TestCheckKeyPrefixesCrossSlotNeedsNoNetwork(t *testing.T) {
	client := &redis.ClusterClient{}
	rows, err := CheckKeyPrefixes(t.Context(), client, []string{"{a}:1"}, "{a}:", "{b}:")
	if err != nil || len(rows) != 1 || rows[0].Status != "cross_slot" {
		t.Fatalf("cross-slot preview = %+v, %v", rows, err)
	}
}

func TestCheckKeyPrefixesTargetAppearsAfterPreview(t *testing.T) {
	ctx, client := t.Context(), testRedisClient(t)
	if err := client.Set(ctx, "before", "original", time.Minute).Err(); err != nil {
		t.Fatal(err)
	}
	keys := []string{"before"}
	rows, err := CheckKeyPrefixes(ctx, client, keys, "", "new:")
	if err != nil || len(rows) != 1 || rows[0].Status != "ready" {
		t.Fatalf("preview = %+v, %v", rows, err)
	}
	if err := client.Set(ctx, "new:before", "other", time.Hour).Err(); err != nil {
		t.Fatal(err)
	}
	if n, err := AddKeysPrefix(ctx, client, keys, "new:"); n != 0 || err != nil {
		t.Fatalf("rename = %d, %v", n, err)
	}
	if client.Get(ctx, "before").Val() != "original" || client.Get(ctx, "new:before").Val() != "other" {
		t.Fatal("source or destination modified")
	}
}
