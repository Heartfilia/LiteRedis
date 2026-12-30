package redis

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
	"weak"

	"LiteRedis/backend/config"

	"github.com/redis/go-redis/v9"
)

var (
	errSetMemberNotFound  = errors.New("set member does not exist")
	errZSetMemberNotFound = errors.New("zset member does not exist")
	errStringKeyNotFound  = errors.New("string key does not exist")

	setStringPreserveTTLScript = redis.NewScript(`
local ttl = redis.call('PTTL', KEYS[1])
if ttl == -2 then
  return 0
end
if ttl >= 0 then redis.call('SET', KEYS[1], ARGV[1], 'PX', math.max(1, ttl))
else redis.call('SET', KEYS[1], ARGV[1]) end
return 1
`)

	renameSetMemberScript = redis.NewScript(`
local source = ARGV[1]
local destination = ARGV[2]
if redis.call('SISMEMBER', KEYS[1], source) == 0 then
  return 0
end
if source == destination then
  return 1
end
redis.call('SADD', KEYS[1], destination)
redis.call('SREM', KEYS[1], source)
return 1
`)

	renameZSetMemberScript = redis.NewScript(`
local source = ARGV[1]
local destination = ARGV[2]
local score = redis.call('ZSCORE', KEYS[1], source)
if not score then
  return 0
end
if source == destination then
  return 1
end
redis.call('ZADD', KEYS[1], score, destination)
redis.call('ZREM', KEYS[1], source)
return 1
`)
)

// GetValue 读取 key 的值（按类型分支），支持 cursor/offset 分页。
// cursor=0, offset=0 表示第一页。loadCount 控制每次加载条数（≤0 取默认）。
// maxStringValueBytes string 可完整读取和编辑的字节上限；超过后只返回少量预览字符。
const maxStringValueBytes = 5 << 20 // 5MB

// 超大 string 只回传前 2000 个字符，避免把 5MB 内容传到前端后卡住界面。
// GETRANGE 的 end 是包含的，按 UTF-8 单字符最多 4 字节预留读取窗口。
const (
	maxStringPreviewRunes = 2000
	maxStringPreviewBytes = maxStringPreviewRunes * 4
)

// truncatePreviewRunes 保留前 maxRunes 个字符，并替换窗口末尾被截断的 UTF-8 序列。
func truncatePreviewRunes(s string, maxRunes int) string {
	s = strings.ToValidUTF8(s, "\uFFFD")
	runes := []rune(s)
	if len(runes) > maxRunes {
		runes = runes[:maxRunes]
	}
	return string(runes)
}

// truncateUTF8Safe 按字节截断并回退到最后一个完整 UTF-8 字符边界
func truncateUTF8Safe(s string, limit int) string {
	if len(s) <= limit {
		return s
	}
	s = s[:limit]
	for len(s) > 0 && !utf8.ValidString(s) {
		s = s[:len(s)-1]
	}
	return s
}

const (
	// listChunkSize 一次从 Redis 读取的列表块大小，用于摊薄大 offset 的遍历成本
	listChunkSize = 500
	listChunkTTL  = 10 * time.Second
	listChunkMax  = 16
)

type listChunk struct {
	owner     any
	start     int64
	items     []string
	fetchedAt time.Time
}

var listChunkCache = struct {
	sync.Mutex
	entries map[string]listChunk
}{entries: make(map[string]listChunk)}

// InvalidateListChunks 列表内容变化后清掉缓存，避免翻页读到旧数据
func InvalidateListChunks(scope, key string) {
	if scope == "" || key == "" {
		return
	}
	listChunkCache.Lock()
	delete(listChunkCache.entries, scope+"\x00"+key)
	listChunkCache.Unlock()
}

// A write may finish after the workspace changes DB. Invalidate by connection,
// not by the workspace DB observed after the write.
func InvalidateConnectionListChunks(connID string) {
	listChunkCache.Lock()
	defer listChunkCache.Unlock()
	for key := range listChunkCache.entries {
		if strings.HasPrefix(key, connID+"|") {
			delete(listChunkCache.entries, key)
		}
	}
}

// A profile and DB can be reused after reconnecting to a different server.
// Weak identities distinguish client lifetimes, including late old reads,
// without keeping a closed pool (and its credentials) alive in the cache.
func listClientIdentity(client redis.UniversalClient) any {
	switch c := client.(type) {
	case *redis.Client:
		return weak.Make(c)
	case *redis.ClusterClient:
		return weak.Make(c)
	default:
		return nil
	}
}

// peekListChunk 命中未过期的缓存块时直接返回切片
func peekListChunk(client redis.UniversalClient, scope, key string, offset, count int64) ([]string, bool) {
	if scope == "" || offset <= 0 || count <= 0 {
		return nil, false
	}
	listChunkCache.Lock()
	entry, ok := listChunkCache.entries[scope+"\x00"+key]
	listChunkCache.Unlock()
	if !ok || entry.owner != listClientIdentity(client) || time.Since(entry.fetchedAt) >= listChunkTTL {
		return nil, false
	}
	if offset < entry.start || offset+count > entry.start+int64(len(entry.items)) {
		return nil, false
	}
	from := offset - entry.start
	return entry.items[from : from+count], true
}

// storeListChunk 记录一块列表数据，超出上限时淘汰最早的一条
func storeListChunk(client redis.UniversalClient, scope, key string, offset int64, items []string) {
	owner := listClientIdentity(client)
	if scope == "" || owner == nil {
		return
	}
	listChunkCache.Lock()
	defer listChunkCache.Unlock()
	if len(listChunkCache.entries) >= listChunkMax {
		var oldestKey string
		var oldest time.Time
		for k, v := range listChunkCache.entries {
			if oldestKey == "" || v.fetchedAt.Before(oldest) {
				oldestKey, oldest = k, v.fetchedAt
			}
		}
		if oldestKey != "" {
			delete(listChunkCache.entries, oldestKey)
		}
	}
	listChunkCache.entries[scope+"\x00"+key] = listChunk{owner: owner, start: offset, items: items, fetchedAt: time.Now()}
}

// readListWindow 返回 offset 起 count 条；命中缓存直接返回，否则整块读取后缓存。
// offset 为 0（刷新首屏）时总是读最新数据。
func readListWindow(ctx context.Context, client redis.UniversalClient, scope, key string, offset, count int64) ([]string, error) {
	if count <= 0 {
		count = 20
	}
	if items, ok := peekListChunk(client, scope, key, offset, count); ok {
		return items, nil
	}
	size := int64(listChunkSize)
	if count > size {
		size = count
	}
	items, err := client.LRange(ctx, key, offset, offset+size-1).Result()
	if err != nil && err != redis.Nil {
		return nil, err
	}
	storeListChunk(client, scope, key, offset, items)
	if int64(len(items)) > count {
		return items[:count], nil
	}
	return items, nil
}

// GetValue 读取 key 的部分内容。keyType 由前端提供（key 列表里已知），
// 用它可以把 TTL / 总数 / 数据合并成一次往返；为空或类型不符时退回探测路径。
func GetValue(ctx context.Context, client redis.UniversalClient, key string, settings config.AppSettings, cursor uint64, offset int, zsetSort, streamStart, scope, keyType string) (config.KeyValue, error) {
	// A search-result jump reads exactly one fresh list page. Do not reuse
	// the normal 500-item sequential cache or probe a replacement type.
	if keyType == "list-window" {
		if offset < 0 || offset >= valueMaxItems {
			return config.KeyValue{}, errors.New("invalid list search offset")
		}
		return getValueKnownType(ctx, client, key, keyType, settings, cursor, offset, zsetSort, scope)
	}
	if keyType != "" {
		kv, err := getValueKnownType(ctx, client, key, keyType, settings, cursor, offset, zsetSort, scope)
		if err == nil {
			return kv, nil
		}
		if !errors.Is(err, errFallbackToProbe) && !strings.Contains(strings.ToUpper(err.Error()), "WRONGTYPE") {
			return kv, err
		}
	}
	return getValueWithProbe(ctx, client, key, settings, cursor, offset, zsetSort, streamStart, scope)
}

func getValueWithProbe(ctx context.Context, client redis.UniversalClient, key string, settings config.AppSettings, cursor uint64, offset int, zsetSort, streamStart, scope string) (config.KeyValue, error) {
	keyInfo, err := GetKeyInfo(ctx, client, key)
	if err != nil {
		return config.KeyValue{}, err
	}

	kv := config.KeyValue{
		Key:        key,
		Type:       keyInfo.Type,
		TTL:        keyInfo.TTL,
		TotalCount: -1,
	}

	def := config.DefaultSettings()

	hashCount := settings.HashLoadCount
	if hashCount <= 0 {
		hashCount = def.HashLoadCount
	}
	listCount := settings.ListLoadCount
	if listCount <= 0 {
		listCount = def.ListLoadCount
	}
	setCount := settings.SetLoadCount
	if setCount <= 0 {
		setCount = def.SetLoadCount
	}
	zsetCount := settings.ZSetLoadCount
	if zsetCount <= 0 {
		zsetCount = def.ZSetLoadCount
	}
	streamCount := settings.StreamLoadCount
	if streamCount <= 0 {
		streamCount = def.StreamLoadCount
	}

	switch keyInfo.Type {
	case "string":
		return readStringPreview(ctx, client, key)

	case "hash":
		result := make(map[string]string)
		loaded := int64(0)
		for {
			keys, newCursor, err := client.HScan(ctx, key, cursor, "*", hashCount).Result()
			if err != nil {
				return kv, err
			}
			for i := 0; i+1 < len(keys); i += 2 {
				result[keys[i]] = keys[i+1]
				loaded++
			}
			cursor = newCursor
			if cursor == 0 || loaded >= hashCount {
				break
			}
		}
		kv.HashVal = result
		kv.NextCursor = cursor
		kv.HasMore = cursor != 0
		// 总数在 GetKeyInfo 的同一次往返里已经拿到了
		kv.TotalCount = keyInfo.Count

	case "list":
		// LRANGE 的复杂度是 O(offset)，越往后翻越慢。
		// 这里按整块读取并缓存，顺序翻页时只有每 500 条才会真正打一次 Redis。
		val, err := readListWindow(ctx, client, scope, key, int64(offset), listCount)
		if err != nil {
			return kv, err
		}
		total := keyInfo.Count
		kv.ListVal = val
		kv.NextOffset = offset + len(val)
		kv.TotalCount = total
		kv.HasMore = int64(offset+len(val)) < total

	case "set":
		var members []string
		for {
			batch, newCursor, err := client.SScan(ctx, key, cursor, "*", setCount).Result()
			if err != nil {
				return kv, err
			}
			members = append(members, batch...)
			cursor = newCursor
			if cursor == 0 || int64(len(members)) >= setCount {
				break
			}
		}
		kv.SetVal = members
		kv.NextCursor = cursor
		kv.HasMore = cursor != 0
		kv.TotalCount = keyInfo.Count

	case "zset":
		end := int64(offset) + zsetCount - 1
		var (
			vals []redis.Z
			err  error
		)
		if zsetSort == "desc" {
			vals, err = client.ZRevRangeWithScores(ctx, key, int64(offset), end).Result()
		} else {
			vals, err = client.ZRangeWithScores(ctx, key, int64(offset), end).Result()
		}
		if err != nil {
			return kv, err
		}
		total := keyInfo.Count
		members := make([]config.ZSetMember, len(vals))
		for i, z := range vals {
			members[i] = config.ZSetMember{
				Member: fmt.Sprintf("%v", z.Member),
				Score:  z.Score,
			}
		}
		kv.ZSetVal = members
		kv.NextOffset = offset + len(vals)
		kv.TotalCount = total
		kv.HasMore = int64(offset+len(vals)) < total

	case "stream":
		entries, nextID, hasMore, err := getStreamPage(ctx, client, key, streamCount, streamStart)
		if err != nil {
			return kv, err
		}
		total := keyInfo.Count
		kv.StreamVal = entries
		kv.NextStreamID = nextID
		kv.HasMore = hasMore
		kv.TotalCount = total
	}

	return kv, nil
}

// getStreamPage reads newest-to-oldest stream entries. The next ID is used as
// an exclusive upper bound so entries added while paging cannot duplicate a
// previously returned item.
func getStreamPage(ctx context.Context, client redis.UniversalClient, key string, count int64, start string) ([]config.StreamEntry, string, bool, error) {
	if count <= 0 {
		count = config.DefaultSettings().StreamLoadCount
	}
	if start == "" {
		start = "+"
	} else if start != "+" && !strings.HasPrefix(start, "(") {
		start = "(" + start
	}
	vals, err := client.XRevRangeN(ctx, key, start, "-", count+1).Result()
	if err != nil {
		return nil, "", false, err
	}
	hasMore := int64(len(vals)) > count
	if hasMore {
		vals = vals[:count]
	}
	entries := make([]config.StreamEntry, len(vals))
	for i, msg := range vals {
		fields := make(map[string]string, len(msg.Values))
		for k, v := range msg.Values {
			fields[k] = fmt.Sprintf("%v", v)
		}
		entries[i] = config.StreamEntry{ID: msg.ID, Fields: fields}
	}
	nextID := ""
	if hasMore && len(entries) > 0 {
		nextID = entries[len(entries)-1].ID
	}
	return entries, nextID, hasMore, nil
}

// SetStringPreserveTTL atomically updates an existing string without resetting
// its current TTL. An expired key is not recreated.
func SetStringPreserveTTL(ctx context.Context, client redis.UniversalClient, key, value string) error {
	updated, err := setStringPreserveTTLScript.Run(ctx, client, []string{key}, value).Int()
	if err != nil {
		return err
	}
	if updated == 0 {
		return fmt.Errorf("%w: %q", errStringKeyNotFound, key)
	}
	return nil
}

// HSet 设置 hash field
func HSet(ctx context.Context, client redis.UniversalClient, key, field, value string) error {
	return client.HSet(ctx, key, field, value).Err()
}

// HDel 删除 hash field
func HDel(ctx context.Context, client redis.UniversalClient, key, field string) error {
	return client.HDel(ctx, key, field).Err()
}

// LPush 向 list 头部插入
func LPush(ctx context.Context, client redis.UniversalClient, key, value string) error {
	return client.LPush(ctx, key, value).Err()
}

// RPush 向 list 尾部插入
func RPush(ctx context.Context, client redis.UniversalClient, key, value string) error {
	return client.RPush(ctx, key, value).Err()
}

// LSet 设置 list 指定索引的值
func LSet(ctx context.Context, client redis.UniversalClient, key string, index int64, value string) error {
	return client.LSet(ctx, key, index, value).Err()
}

// LRem 删除 list 中与 value 相等的元素（count=0 全部删除）
func LRem(ctx context.Context, client redis.UniversalClient, key string, count int64, value string) error {
	return client.LRem(ctx, key, count, value).Err()
}

// SAdd 向 set 添加成员
func SAdd(ctx context.Context, client redis.UniversalClient, key, member string) error {
	return client.SAdd(ctx, key, member).Err()
}

// SRem 从 set 删除成员
func SRem(ctx context.Context, client redis.UniversalClient, key, member string) error {
	return client.SRem(ctx, key, member).Err()
}

// RenameSetMember atomically replaces a set member. If destination already
// exists, Redis merges both members, matching SREM followed by SADD semantics.
func RenameSetMember(ctx context.Context, client redis.UniversalClient, key, source, destination string) error {
	updated, err := renameSetMemberScript.Run(ctx, client, []string{key}, source, destination).Int()
	if err != nil {
		return err
	}
	if updated == 0 {
		return fmt.Errorf("%w: %q", errSetMemberNotFound, source)
	}
	return nil
}

// ZAdd 向 zset 添加成员
func ZAdd(ctx context.Context, client redis.UniversalClient, key, member string, score float64) error {
	return client.ZAdd(ctx, key, redis.Z{Score: score, Member: member}).Err()
}

// ZRem 从 zset 删除成员
func ZRem(ctx context.Context, client redis.UniversalClient, key, member string) error {
	return client.ZRem(ctx, key, member).Err()
}

// RenameZSetMember atomically moves the source member's current score to the
// destination member. Existing destinations are overwritten as with ZADD.
func RenameZSetMember(ctx context.Context, client redis.UniversalClient, key, source, destination string) error {
	updated, err := renameZSetMemberScript.Run(ctx, client, []string{key}, source, destination).Int()
	if err != nil {
		return err
	}
	if updated == 0 {
		return fmt.Errorf("%w: %q", errZSetMemberNotFound, source)
	}
	return nil
}
