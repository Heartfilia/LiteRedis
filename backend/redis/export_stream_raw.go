package redis

import (
	"context"
	"fmt"

	"LiteRedis/backend/config"
	"github.com/redis/go-redis/v9"
)

// go-redis's XRangeN converts Stream field pairs into a map, silently losing
// repeated fields. Inspect the raw reply first and fail rather than exporting
// a successful but incomplete backup. Stream field ordering is not modeled.
func readExportStreamPage(ctx context.Context, client redis.UniversalClient, key, start, end string) ([]config.StreamEntry, error) {
	raw, err := client.Do(ctx, "XRANGE", key, start, end, "COUNT", exportPageSize).Slice()
	if err != nil {
		return nil, err
	}
	entries := make([]config.StreamEntry, 0, len(raw))
	for _, row := range raw {
		pair, ok := row.([]interface{})
		if !ok || len(pair) != 2 {
			return nil, fmt.Errorf("无效的 XRANGE 回复")
		}
		id, ok := pair[0].(string)
		if !ok {
			return nil, fmt.Errorf("无效的 Stream ID 回复")
		}
		fields, ok := pair[1].([]interface{})
		if !ok || len(fields)%2 != 0 {
			return nil, fmt.Errorf("无效的 Stream 字段回复")
		}
		values := make(map[string]string, len(fields)/2)
		for i := 0; i < len(fields); i += 2 {
			field, fieldOK := fields[i].(string)
			value, valueOK := fields[i+1].(string)
			if !fieldOK || !valueOK {
				return nil, fmt.Errorf("无效的 Stream 字段类型")
			}
			if _, exists := values[field]; exists {
				return nil, fmt.Errorf("Stream %q 的消息 %s 包含重复字段；无法无损导出，已停止", key, id)
			}
			values[field] = value
		}
		entries = append(entries, config.StreamEntry{ID: id, Fields: values})
	}
	return entries, nil
}
