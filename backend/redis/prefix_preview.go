package redis

import (
	"context"
	"errors"
	"strings"

	"LiteRedis/backend/config"
	"github.com/redis/go-redis/v9"
)

type PrefixCheck struct {
	Key    string `json:"key"`
	Target string `json:"target"`
	Status string `json:"status"`
}

func prefixPlan(client redis.UniversalClient, keys []string, from, to string) ([]PrefixCheck, error) {
	if len(keys) == 0 || len(keys) > ExportMaxKeys || strings.TrimSpace(to) == "" || from == to {
		return nil, &InvalidExportError{Err: errors.New("invalid prefix selection")}
	}
	_, cluster := client.(*redis.ClusterClient)
	rows := make([]PrefixCheck, len(keys))
	seen := make(map[string]bool, len(keys))
	remaining := 8 << 20 // Bound the names returned to the WebView, including repeated prefixes.
	for i, key := range keys {
		if seen[key] {
			return nil, &InvalidExportError{Err: errors.New("duplicate source key")}
		}
		seen[key] = true
		remaining -= len(key)
		suffix, matches := strings.CutPrefix(key, from)
		if matches {
			remaining -= len(to) + len(suffix)
		}
		if remaining < 0 {
			return nil, &InvalidExportError{Err: errors.New("prefix preview exceeds 8 MiB")}
		}
		rows[i].Key = key
		if !matches {
			rows[i].Status = "unmatched"
			continue
		}
		rows[i].Target = to + suffix
		if cluster && redisKeySlot(key) != redisKeySlot(rows[i].Target) {
			rows[i].Status = "cross_slot"
		}
	}
	return rows, nil
}

// CheckKeyPrefixes only probes existence. Separate single-key commands also
// work on Cluster. Never expose a partially checked plan on a read failure.
func CheckKeyPrefixes(ctx context.Context, client redis.UniversalClient, keys []string, from, to string) ([]PrefixCheck, error) {
	rows, err := prefixPlan(client, keys, from, to)
	if err != nil {
		return nil, err
	}
	for start := 0; start < len(rows); start += batchKeyChunk {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		chunk := rows[start:min(start+batchKeyChunk, len(rows))]
		pipe := client.Pipeline()
		type probe struct{ source, target *redis.IntCmd }
		checks := make([]probe, len(chunk))
		for i, row := range chunk {
			if row.Status == "" {
				checks[i] = probe{pipe.Exists(ctx, row.Key), pipe.Exists(ctx, row.Target)}
			}
		}
		if pipe.Len() == 0 {
			continue
		}
		if _, err := pipe.Exec(ctx); err != nil {
			return nil, err
		}
		for i, check := range checks {
			if check.source == nil {
				continue
			}
			switch {
			case check.source.Val() == 0:
				chunk[i].Status = "missing"
			case check.target.Val() != 0:
				chunk[i].Status = "conflict"
			default:
				chunk[i].Status = "ready"
			}
		}
	}
	return rows, nil
}

// ExecuteKeyPrefixes associates each reply with the original key. A pipeline
// can contain both successes and errors, and Exec reports only the first error.
func ExecuteKeyPrefixes(ctx context.Context, client redis.UniversalClient, keys []string, from, to string) ([]config.BatchKeyOutcome, int, error) {
	plan, err := prefixPlan(client, keys, from, to)
	if err != nil {
		return nil, 0, err
	}
	rows := make([]config.BatchKeyOutcome, len(plan))
	for i, item := range plan {
		rows[i] = config.BatchKeyOutcome{Key: item.Key, Status: "unexecuted", Code: "stopped"}
		if item.Status != "" {
			rows[i].Status, rows[i].Code = "skipped", item.Status
		}
	}
	affected := 0
	for start := 0; start < len(plan); start += batchKeyChunk {
		if ctx.Err() != nil {
			return rows, affected, &InvalidExportError{Err: ctx.Err()}
		}
		chunk := plan[start:min(start+batchKeyChunk, len(plan))]
		pipe := client.Pipeline()
		cmds := make([]*redis.Cmd, len(chunk))
		for i, item := range chunk {
			if item.Status == "" {
				// Keep the raw integer reply: nil means no reply, not a false
				// BoolCmd. RENAMENX protects against targets created after preview.
				cmds[i] = pipe.Do(ctx, "renamenx", item.Key, item.Target)
			}
		}
		if pipe.Len() == 0 {
			continue
		}
		_, execErr := pipe.Exec(ctx)
		for i, cmd := range cmds {
			if cmd == nil {
				continue
			}
			row := &rows[start+i]
			value, cmdErr := cmd.Result()
			switch {
			case cmdErr == nil && value == int64(1):
				row.Status, row.Code = "success", ""
				affected++
			case cmdErr == nil && value == int64(0):
				row.Status, row.Code = "skipped", "conflict"
			default:
				if cmdErr == nil {
					cmdErr = errors.New("missing RENAMENX reply")
				}
				row.Status, row.Code = "failed", RedisErrorCode(cmdErr)
				if row.Code == "outcome_unknown" || row.Code == "partial_possible" {
					row.Status = "unknown"
					execErr = cmdErr
				} else if strings.EqualFold(cmdErr.Error(), "ERR no such key") {
					row.Code = "missing"
				}
				if execErr == nil {
					execErr = cmdErr
				}
			}
		}
		if execErr != nil {
			return rows, affected, execErr
		}
	}
	return rows, affected, nil
}
