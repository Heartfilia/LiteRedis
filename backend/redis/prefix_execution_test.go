package redis

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/redis/go-redis/v9"
)

func TestPrefixReportMixedReplies(t *testing.T) {
	ctx, client := t.Context(), testRedisClient(t)
	for _, key := range []string{"a:ok", "a:conflict", "b:conflict", "a:last"} {
		if err := client.Set(ctx, key, key, time.Minute).Err(); err != nil {
			t.Fatal(err)
		}
	}
	keys := []string{"a:ok", "a:conflict", "other", "a:missing", "a:last"}
	rows, n, err := ExecuteKeyPrefixes(ctx, client, keys, "a:", "b:")
	if err == nil || len(rows) != len(keys) || n != 2 {
		t.Fatalf("rows=%+v count=%d err=%v", rows, n, err)
	}
	for i, want := range []string{"success/", "skipped/conflict", "skipped/unmatched", "failed/missing", "success/"} {
		if rows[i].Key != keys[i] || rows[i].Status+"/"+rows[i].Code != want {
			t.Fatalf("row %d: %+v, want %s", i, rows[i], want)
		}
	}
	if client.Get(ctx, "b:conflict").Val() != "b:conflict" || client.Get(ctx, "b:last").Val() != "a:last" {
		t.Fatal("report disagrees with actual data")
	}
}

func TestPrefixReportUncertainReplyStopsLaterBatches(t *testing.T) {
	client := testRedisClient(t)
	keys := make([]string, batchKeyChunk+2)
	for i := range keys {
		keys[i] = fmt.Sprint(i)
	}
	var calls int
	client.AddHook(memoryReportHook{process: func(cmd redis.Cmder) bool {
		if cmd.Name() != "renamenx" {
			return false
		}
		calls++
		switch cmd.Args()[1] {
		case "0":
			cmd.SetErr(errors.New("NOPERM command denied"))
		case "1":
			cmd.SetErr(errors.New("reply lost"))
		case "2": // No reply at all must not count as a conflict.
		default:
			cmd.(*redis.Cmd).SetVal(int64(1))
		}
		return true
	}})
	rows, n, err := ExecuteKeyPrefixes(t.Context(), client, keys, "", "b:")
	if RedisErrorCode(err) != "outcome_unknown" || calls != batchKeyChunk || n != batchKeyChunk-3 || len(rows) != len(keys) {
		t.Fatalf("calls=%d count=%d rows=%d err=%v", calls, n, len(rows), err)
	}
	if rows[0].Code != "permission_denied" || rows[1].Status != "unknown" || rows[2].Status != "unknown" || rows[batchKeyChunk].Status != "unexecuted" {
		t.Fatal("failed, unknown and unexecuted commands must be distinct")
	}
}

func TestPrefixReportCancelledBeforeDispatch(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	rows, n, err := ExecuteKeyPrefixes(ctx, nil, []string{"a"}, "", "b:")
	if err == nil || n != 0 || len(rows) != 1 || rows[0].Status != "unexecuted" {
		t.Fatalf("cancelled results: %+v, %d, %v", rows, n, err)
	}
}
