package redis

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestLRemoveAtChecked(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)
	for _, tc := range []struct {
		key      string
		index    int64
		expected string
		code     string
	}{
		{"middle", 2, "A", ""}, {"last", 4, "A", ""}, {"first", 0, "A", ""},
		{"empty", 1, "", ""}, {"changed", 3, "A", "conflict"},
		{"past-end", 5, "", "conflict"}, {"negative", -1, "A", "invalid"},
	} {
		t.Run(tc.key, func(t *testing.T) {
			want := []string{"A", "", "A", "B", "A"}
			if err := client.RPush(ctx, tc.key, want).Err(); err != nil {
				t.Fatal(err)
			}
			if err := client.Expire(ctx, tc.key, time.Minute).Err(); err != nil {
				t.Fatal(err)
			}
			result := LRemoveAtChecked(ctx, client, tc.key, tc.index, tc.expected)
			if result.Success != (tc.code == "") || result.Code != tc.code {
				t.Fatalf("result=%+v", result)
			}
			if result.Success {
				want = slices.Delete(want, int(tc.index), int(tc.index)+1)
			}
			if got, err := client.LRange(ctx, tc.key, 0, -1).Result(); err != nil || !slices.Equal(got, want) {
				t.Fatalf("got %q, want %q: %v", got, want, err)
			}
			if ttl := client.TTL(ctx, tc.key).Val(); ttl != time.Minute {
				t.Fatalf("TTL changed: %v", ttl)
			}
		})
	}
	client.RPush(ctx, "single", "A")
	if result := LRemoveAtChecked(ctx, client, "single", 0, "A"); !result.Success || client.Exists(ctx, "single").Val() != 0 {
		t.Fatalf("last element not deleted: %+v", result)
	}
	client.Set(ctx, "other", "A", 0)
	for _, key := range []string{"single", "other"} {
		if result := LRemoveAtChecked(ctx, client, key, 0, "A"); result.Success || result.Code != "conflict" {
			t.Fatalf("%s should conflict: %+v", key, result)
		}
	}
}

func TestLRemoveAtCheckedMarkerSafety(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)
	want := []string{"collision", "", "row", "row"}
	if err := client.RPush(ctx, "key", want).Err(); err != nil {
		t.Fatal(err)
	}
	// Simulate a server refusal after LSET, not just a failed permission probe.
	refused := strings.Replace(listRemoveAtScript, "local removed = redis.pcall('LREM', key, 1, marker)", "local removed = {err='NOPERM'}", 1)
	for marker, script := range map[string]string{"collision": listRemoveAtScript, "unused": refused} {
		n, err := client.Eval(ctx, script, []string{"key"}, 2, "row", marker).Int64()
		if marker == "collision" && (err != nil || n != 0) || marker == "unused" && (err == nil || !strings.Contains(err.Error(), "NOPERM")) {
			t.Fatalf("unexpected %s result: %d %v", marker, n, err)
		}
		if got := client.LRange(ctx, "key", 0, -1).Val(); !slices.Equal(got, want) {
			t.Fatalf("%s changed data: %q", marker, got)
		}
	}
}
