package redis

import (
	"context"
	"errors"
	"strings"

	"LiteRedis/backend/config"
	"github.com/redis/go-redis/v9"
)

type BatchKeyCheck struct {
	Key string `json:"key"`
	TTL int64  `json:"ttl"`
}

func validateBatchKeys(keys []string) error {
	if len(keys) == 0 || len(keys) > ExportMaxKeys {
		return &InvalidExportError{Err: errors.New("invalid batch size")}
	}
	remaining := 8 << 20
	seen := make(map[string]bool, len(keys))
	for _, key := range keys {
		remaining -= len(key)
		if remaining < 0 || seen[key] {
			return &InvalidExportError{Err: errors.New("duplicate key or batch name limit exceeded")}
		}
		seen[key] = true
	}
	return nil
}

// TTL includes existence (-2), persistence (-1), and sub-second expiry (0).
// Read raw seconds to avoid duration overflow on long-lived keys.
func CheckBatchKeys(ctx context.Context, client redis.UniversalClient, keys []string) ([]BatchKeyCheck, error) {
	if err := validateBatchKeys(keys); err != nil {
		return nil, err
	}
	rows := make([]BatchKeyCheck, len(keys))
	for start := 0; start < len(keys); start += batchKeyChunk {
		chunk := keys[start:min(start+batchKeyChunk, len(keys))]
		pipe := client.Pipeline()
		cmds := make([]*redis.Cmd, len(chunk))
		for i, key := range chunk {
			cmds[i] = pipe.Do(ctx, "ttl", key)
		}
		if _, err := pipe.Exec(ctx); err != nil {
			return nil, err
		}
		for i, cmd := range cmds {
			seconds, ok := cmd.Val().(int64)
			if cmd.Err() != nil || !ok || seconds < -2 {
				return nil, errors.New("incomplete TTL preview")
			}
			rows[start+i] = BatchKeyCheck{Key: chunk[i], TTL: seconds}
		}
	}
	return rows, nil
}

func ExecuteDeleteKeys(ctx context.Context, client redis.UniversalClient, keys []string) ([]config.BatchKeyOutcome, int, error) {
	return executeKeyBatch(ctx, client, keys, "unlink", 0)
}

func ExecuteKeysTTL(ctx context.Context, client redis.UniversalClient, keys []string, seconds int64) ([]config.BatchKeyOutcome, int, error) {
	if err := validateKeyTTL(seconds); err != nil {
		return nil, 0, err
	}
	if seconds == -1 {
		return executeKeyBatch(ctx, client, keys, "persist", 0)
	}
	return executeKeyBatch(ctx, client, keys, "expire", seconds)
}

// Only fall back on old servers if every command explicitly rejected UNLINK.
// Never replay a mixed batch, an ACL rejection or a lost response.
func unlinkUnavailable(cmds []*redis.Cmd) bool {
	for _, cmd := range cmds {
		if cmd.Err() == nil || !strings.HasPrefix(strings.ToLower(cmd.Err().Error()), "err unknown command ") {
			return false
		}
	}
	return true
}

func executeKeyBatch(ctx context.Context, client redis.UniversalClient, keys []string, op string, seconds int64) ([]config.BatchKeyOutcome, int, error) {
	if err := validateBatchKeys(keys); err != nil {
		return nil, 0, err
	}
	rows := make([]config.BatchKeyOutcome, len(keys))
	for i, key := range keys {
		rows[i] = config.BatchKeyOutcome{Key: key, Status: "unexecuted", Code: "stopped"}
	}
	affected := 0
	for start := 0; start < len(keys); {
		if ctx.Err() != nil {
			return rows, affected, &InvalidExportError{Err: ctx.Err()}
		}
		chunk := keys[start:min(start+batchKeyChunk, len(keys))]
		pipe := client.Pipeline()
		cmds := make([]*redis.Cmd, len(chunk))
		for i, key := range chunk {
			if op == "expire" {
				cmds[i] = pipe.Do(ctx, op, key, seconds)
			} else {
				cmds[i] = pipe.Do(ctx, op, key)
			}
		}
		_, execErr := pipe.Exec(ctx)
		if op == "unlink" && unlinkUnavailable(cmds) {
			op = "del"
			continue
		}
		for i, cmd := range cmds {
			row := &rows[start+i]
			value, err := cmd.Result()
			switch {
			case err == nil && value == int64(1):
				row.Status, row.Code = "success", ""
				affected++
			case err == nil && value == int64(0):
				row.Status, row.Code = "skipped", "missing"
				if op == "persist" {
					row.Code = "missing_or_persistent"
				}
			default:
				if err == nil {
					err = errors.New("missing or invalid Redis integer response")
				}
				row.Status, row.Code = "failed", RedisErrorCode(err)
				if row.Code == "outcome_unknown" || row.Code == "partial_possible" {
					row.Status = "unknown"
					execErr = err
				} else if execErr == nil {
					execErr = err
				}
			}
		}
		if execErr != nil {
			return rows, affected, execErr
		}
		start += len(chunk)
	}
	return rows, affected, nil
}
