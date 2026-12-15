package redis

import (
	"context"
	"errors"
	"time"

	"github.com/redis/go-redis/v9"
)

// KeyInspection is a sample, not a consistent snapshot. Unknown length or
// memory is -1; zero is meaningful, e.g. STRLEN on an empty string.
type KeyInspection struct {
	Name  string `json:"name"`
	Type  string `json:"type"`
	TTL   int64  `json:"ttl"`
	Bytes int64  `json:"bytes"`
	Count int64  `json:"count"`
}

func queueKeyLength(ctx context.Context, p redis.Pipeliner, key, kind string) *redis.IntCmd {
	switch kind {
	case "string":
		return p.StrLen(ctx, key)
	case "hash":
		return p.HLen(ctx, key)
	case "list":
		return p.LLen(ctx, key)
	case "set":
		return p.SCard(ctx, key)
	case "zset":
		return p.ZCard(ctx, key)
	case "stream":
		return p.XLen(ctx, key)
	}
	return nil
}

// InspectLoadedKeys only touches explicit keys. Never scan the DB, fetch
// values, or fall back to expensive serialization when MEMORY is unavailable.
func InspectLoadedKeys(ctx context.Context, client redis.UniversalClient, keys []string) ([]KeyInspection, error) {
	if len(keys) == 0 || len(keys) > 500 {
		return nil, errors.New("expected 1 to 500 keys")
	}
	pipe := client.Pipeline()
	types := make([]*redis.StatusCmd, len(keys))
	ttls := make([]*redis.DurationCmd, len(keys))
	for i, key := range keys {
		types[i] = pipe.Type(ctx, key)
		ttls[i] = pipe.TTL(ctx, key)
	}
	if _, err := pipe.Exec(ctx); err != nil {
		return nil, err
	}
	rows := make([]KeyInspection, len(keys))
	sizes := make([]*redis.IntCmd, len(keys))
	counts := make([]*redis.IntCmd, len(keys))
	for i, key := range keys {
		kind, ttl := types[i].Val(), ttls[i].Val()
		rows[i] = KeyInspection{Name: key, Type: kind, TTL: -1, Bytes: -1, Count: -1}
		if kind == "none" || ttl == -2 {
			rows[i].Type, rows[i].TTL = "none", -2
			continue
		}
		if ttl >= 0 {
			rows[i].TTL = int64(ttl / time.Second)
		}
		sizes[i] = pipe.MemoryUsage(ctx, key)
		counts[i] = queueKeyLength(ctx, pipe, key, kind)
	}
	// Older servers and restricted accounts may reject only MEMORY. Keep
	// successful lengths, but fail the batch on transport errors.
	if _, err := pipe.Exec(ctx); !optionalMetricError(err) {
		return nil, err
	}
	for i := range rows {
		// Exec reports only the first error. A MEMORY rejection on one shard
		// must not hide a transport failure on a later command.
		for _, cmd := range []*redis.IntCmd{sizes[i], counts[i]} {
			if cmd != nil && !optionalMetricError(cmd.Err()) {
				return nil, cmd.Err()
			}
		}
		if sizes[i] != nil && sizes[i].Err() == nil {
			rows[i].Bytes = sizes[i].Val()
		}
		if counts[i] != nil && counts[i].Err() == nil {
			rows[i].Count = counts[i].Val()
		}
	}
	return rows, ctx.Err()
}

func optionalMetricError(err error) bool {
	var serverErr redis.Error
	return err == nil || errors.Is(err, redis.Nil) || errors.As(err, &serverErr)
}
