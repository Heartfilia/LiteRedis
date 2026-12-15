package redis

import (
	"context"
	"crypto/rand"
	"unicode/utf8"

	"LiteRedis/backend/config"
	"github.com/redis/go-redis/v9"
)

// Redis scripts are isolated but not rolled back on errors. Check for a marker
// collision and exercise LREM on the absent marker before altering the list;
// an unavailable command or denied permission must not leave a marker behind.
const listRemoveAtScript = `
local key, index, expected, marker = KEYS[1], ARGV[1], ARGV[2], ARGV[3]
if redis.call('TYPE', key).ok ~= 'list' then return 0 end
if redis.call('LINDEX', key, index) ~= expected then return 0 end
if index == '0' then redis.call('LPOP', key); return 1 end
if tonumber(index) == redis.call('LLEN', key) - 1 then redis.call('RPOP', key); return 1 end

local pos = redis.pcall('LPOS', key, marker)
if type(pos) == 'table' and pos.err then return pos end
if pos then return 0 end
local probe = redis.pcall('LREM', key, 1, marker)
if type(probe) == 'table' and probe.err then return probe end
if probe ~= 0 then return -1 end
redis.call('LSET', key, index, marker)
local removed = redis.pcall('LREM', key, 1, marker)
if removed == 1 then return 1 end
redis.call('LSET', key, index, expected)
if type(removed) == 'table' and removed.err then return removed end
return 0`

// LRemoveAtChecked deletes one row by its original zero-based position, never
// by the first occurrence of its value. No unguarded fallback on EVAL failure.
func LRemoveAtChecked(ctx context.Context, client redis.UniversalClient, key string, index int64, expected string) config.EditResult {
	if index < 0 || len(expected) > maxStringValueBytes || !utf8.ValidString(expected) {
		return config.EditResult{Code: "invalid", Message: "Expected a nonnegative index and a UTF-8 list value of at most 5 MiB"}
	}
	n, err := client.Eval(ctx, listRemoveAtScript, []string{key}, index, expected, rand.Text()).Int64()
	if err == nil && n == -1 {
		return config.EditResult{Code: "partial_possible", Message: "Unexpected list removal count"}
	}
	return checkedEditResult(n, err)
}
