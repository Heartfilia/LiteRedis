package redis

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/redis/go-redis/v9"
)

func TestBatchKeyPreviewOnlyReadsTTL(t *testing.T) {
	ctx, client := t.Context(), testRedisClient(t)
	client.Set(ctx, "persistent", "value", 0)
	client.Set(ctx, "short", "value", time.Minute)
	keys := []string{"persistent", "short", "gone"}
	for i := 0; i < batchKeyChunk; i++ {
		keys = append(keys, fmt.Sprint(i))
	}
	var calls int
	client.AddHook(exportCommandHook{beforePipeline: func(cmds []redis.Cmder) error {
		if len(cmds) > batchKeyChunk {
			t.Fatal("oversized preview")
		}
		for _, cmd := range cmds {
			if cmd.Name() != "ttl" {
				t.Fatal(cmd.Name())
			}
			calls++
		}
		return nil
	}})
	rows, err := CheckBatchKeys(ctx, client, keys)
	if err != nil || len(rows) != len(keys) || calls != len(keys) || rows[0].TTL != -1 || rows[1].TTL <= 0 || rows[2].TTL != -2 {
		t.Fatalf("preview rows=%d calls=%d err=%v", len(rows), calls, err)
	}
	for _, bad := range [][]string{nil, {"same", "same"}, {strings.Repeat("x", 8<<20+1)}, make([]string, ExportMaxKeys+1)} {
		if _, err := CheckBatchKeys(ctx, nil, bad); RedisErrorCode(err) != "invalid" {
			t.Fatal("invalid preview accepted")
		}
		if _, _, err := ExecuteDeleteKeys(ctx, nil, bad); RedisErrorCode(err) != "invalid" {
			t.Fatal("invalid deletion accepted")
		}
	}
}

func TestBatchKeyPreviewRejectsIncompleteRead(t *testing.T) {
	client := testRedisClient(t)
	client.AddHook(memoryReportHook{process: func(cmd redis.Cmder) bool { return cmd.Name() == "ttl" }})
	if rows, err := CheckBatchKeys(t.Context(), client, []string{"a"}); err == nil || rows != nil {
		t.Fatal("missing TTL became ready")
	}
}

func TestBatchKeyExpiryAfterPreview(t *testing.T) {
	ctx, client := t.Context(), testRedisClient(t)
	keys := []string{"live", "expired"}
	for _, key := range keys {
		client.Set(ctx, key, "original", time.Minute)
	}
	if rows, err := CheckBatchKeys(ctx, client, keys); err != nil || rows[1].TTL <= 0 {
		t.Fatal(rows, err)
	}
	client.Del(ctx, "expired")
	rows, n, err := ExecuteKeysTTL(ctx, client, keys, -1)
	if err != nil || n != 1 || rows[0].Status != "success" || rows[1].Code != "missing_or_persistent" || client.TTL(ctx, "live").Val() != -1 {
		t.Fatal(rows, n, err)
	}
	rows, n, err = ExecuteKeysTTL(ctx, client, keys, 15)
	if err != nil || n != 1 || rows[1].Code != "missing" || client.TTL(ctx, "live").Val() <= 0 || client.Get(ctx, "live").Val() != "original" {
		t.Fatal(rows, n, err)
	}
	rows, n, err = ExecuteDeleteKeys(ctx, client, keys)
	if err != nil || n != 1 || rows[1].Status != "skipped" || rows[1].Code != "missing" || client.Exists(ctx, keys...).Val() != 0 {
		t.Fatal(rows, n, err)
	}
}

func TestBatchKeyLegacyDelete(t *testing.T) {
	ctx, client := t.Context(), testRedisClient(t)
	client.Set(ctx, "a", "value", 0)
	var unlinks int
	client.AddHook(memoryReportHook{process: func(cmd redis.Cmder) bool {
		if cmd.Name() != "unlink" {
			return false
		}
		unlinks++
		cmd.SetErr(errors.New("ERR unknown command 'UNLINK'"))
		return true
	}})
	rows, n, err := ExecuteDeleteKeys(ctx, client, []string{"a", "gone"})
	if err != nil || n != 1 || rows[0].Status != "success" || rows[1].Code != "missing" || unlinks != 2 || client.Exists(ctx, "a").Val() != 0 {
		t.Fatal(rows, n, err)
	}
}

func TestBatchKeyMixedRepliesStopWithoutReplaying(t *testing.T) {
	for _, op := range []string{"unlink", "expire", "persist"} {
		t.Run(op, func(t *testing.T) {
			client := testRedisClient(t)
			keys := make([]string, batchKeyChunk+1)
			for i := range keys {
				keys[i] = fmt.Sprint(i)
			}
			calls := 0
			client.AddHook(memoryReportHook{process: func(cmd redis.Cmder) bool {
				if cmd.Name() != op {
					t.Fatalf("unexpected command: %s", cmd.Name())
				}
				calls++
				switch cmd.Args()[1] {
				case "0":
					cmd.SetErr(errors.New("ERR unknown command 'UNLINK'"))
				case "1":
					cmd.SetErr(errors.New("NOPERM denied"))
				case "2":
					cmd.SetErr(errors.New("lost reply"))
				case "3": // no reply
				default:
					cmd.(*redis.Cmd).SetVal(int64(1))
				}
				return true
			}})
			rows, n, err := executeKeyBatch(t.Context(), client, keys, op, 30)
			if RedisErrorCode(err) != "outcome_unknown" || calls != batchKeyChunk || n != calls-4 || rows[0].Code != "unsupported" || rows[1].Code != "permission_denied" || rows[2].Status != "unknown" || rows[3].Status != "unknown" || rows[batchKeyChunk].Status != "unexecuted" {
				t.Fatalf("calls=%d affected=%d error=%v", calls, n, err)
			}
		})
	}
}
