package redis

import (
	"context"
	"sort"
	"strconv"
	"unicode/utf8"

	"LiteRedis/backend/config"
	"github.com/redis/go-redis/v9"
)

const (
	compareMaxBytes = 1 << 20
	compareMaxItems = 5000
)

// Rows contain [identity, value]. Avoid maps on the JS bridge (arbitrary field
// names), and never use a rounded JS number as an identity or score.
type CompareSnapshot struct {
	Type  string     `json:"type"`
	TTL   int64      `json:"ttl"`
	State string     `json:"state"`
	Rows  [][]string `json:"rows"`
}

// ReadCompareSnapshot reuses the paged export reader and its completeness
// checks. Never expose any partial result, including on encoding errors.
func ReadCompareSnapshot(ctx context.Context, client redis.UniversalClient, key string) (CompareSnapshot, error) {
	kind, err := client.Type(ctx, key).Result()
	if err != nil {
		return CompareSnapshot{}, err
	}
	result := CompareSnapshot{Type: kind, State: "incomplete"}
	switch kind {
	case "none":
		result.State, result.TTL = "missing", -2
		return result, nil
	case "string", "hash", "list", "set", "zset", "stream":
	default:
		result.State = "unsupported"
		return result, nil
	}
	info, err := exportKeyInfo(ctx, client, key)
	if err != nil || info.Type != kind {
		return result, err
	}
	result.TTL = info.TTL
	if info.Count > compareMaxItems || len(key) > compareMaxBytes {
		result.State = "limit"
		return result, nil
	}
	if kind == "string" {
		size, err := client.StrLen(ctx, key).Result()
		if err != nil {
			return result, err
		}
		if size > int64(compareMaxBytes-len(key)) {
			result.State = "limit"
			return result, nil
		}
	} else if size, err := client.MemoryUsage(ctx, key).Result(); err == nil && size > 2*compareMaxBytes {
		// Screen out huge individual members before a page read where MEMORY
		// is available. This is only an estimate; enforce raw budgets below.
		result.State = "limit"
		return result, nil
	}
	entry, err := readKeyForExport(ctx, client, key, compareMaxBytes, compareMaxItems)
	if err != nil || entry.Type != kind {
		return result, ctx.Err() // Never pass export-specific errors or data to the UI.
	}
	return snapshotRows(entry), nil
}

// Comparison and content search use the same stable ordering and UTF-8 checks.
func snapshotRows(entry config.ExportedKey) CompareSnapshot {
	result := CompareSnapshot{Type: entry.Type, TTL: entry.TTL, State: "incomplete"}
	rows := make([][]string, 0)
	switch entry.Type {
	case "string":
		rows = append(rows, []string{"$", entry.String})
	case "hash":
		for field, value := range entry.Hash {
			rows = append(rows, []string{field, value})
		}
		sort.Slice(rows, func(i, j int) bool { return rows[i][0] < rows[j][0] })
	case "list":
		for i, value := range entry.List {
			rows = append(rows, []string{strconv.Itoa(i), value})
		}
	case "set":
		for _, member := range entry.Set {
			rows = append(rows, []string{member, "✓"})
		}
	case "zset":
		for _, item := range entry.ZSet {
			rows = append(rows, []string{item.Member, strconv.FormatFloat(item.Score, 'g', -1, 64)})
		}
	case "stream":
		for _, item := range entry.Stream {
			start := len(rows)
			for field, value := range item.Fields {
				rows = append(rows, []string{item.ID + " / " + field, value})
			}
			fields := rows[start:]
			sort.Slice(fields, func(i, j int) bool { return fields[i][0] < fields[j][0] })
		}
	}
	seen := make(map[string]bool, len(rows))
	for _, row := range rows {
		if !utf8.ValidString(row[0]) || !utf8.ValidString(row[1]) {
			result.State = "binary" // Wails JSON would replace invalid bytes with U+FFFD.
			return result
		}
		if seen[row[0]] {
			return result // e.g. a zset member moved while paging
		}
		seen[row[0]] = true
	}
	result.State, result.Rows = "ok", rows
	return result
}
