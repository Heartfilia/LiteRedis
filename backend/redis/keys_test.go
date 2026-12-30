package redis

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"sort"
	"testing"
	"time"

	"LiteRedis/backend/config"
	"github.com/redis/go-redis/v9"
)

// pipelineHook 在命令发送前模拟另一个客户端写入，稳定复现检查/执行竞态。
type pipelineHook struct {
	before func([]redis.Cmder)
}

func (h pipelineHook) DialHook(next redis.DialHook) redis.DialHook          { return next }
func (h pipelineHook) ProcessHook(next redis.ProcessHook) redis.ProcessHook { return next }
func (h pipelineHook) ProcessPipelineHook(next redis.ProcessPipelineHook) redis.ProcessPipelineHook {
	return func(ctx context.Context, cmds []redis.Cmder) error {
		h.before(cmds)
		return next(ctx, cmds)
	}
}

func TestSingleRenamePreservesBothValuesAndExpirations(t *testing.T) {
	ctx, client := t.Context(), testRedisClient(t)
	for key, ttl := range map[string]time.Duration{"src": time.Minute, "dst": time.Hour} {
		if err := client.Set(ctx, key, key, ttl).Err(); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"", "  ", "src", "dst"} {
		err := RenameKey(ctx, client, "src", name)
		if err == nil || (name == "dst" && RedisErrorCode(err) != "conflict") {
			t.Fatalf("rename to %q: %v", name, err)
		}
	}
	check := func(key, want string, ttl time.Duration) {
		t.Helper()
		if client.Get(ctx, key).Val() != want || client.PTTL(ctx, key).Val() != ttl {
			t.Fatalf("unexpected value or TTL: %s", key)
		}
	}
	check("src", "src", time.Minute)
	check("dst", "dst", time.Hour)
	if err := RenameKey(ctx, client, "src", "new"); err != nil {
		t.Fatal(err)
	}
	check("new", "src", time.Minute)
	if client.Exists(ctx, "src").Val() != 0 {
		t.Fatal("source still present")
	}
}

func TestInvalidKeyTTLDoesNotIssueCommands(t *testing.T) {
	ctx, client := t.Context(), testRedisClient(t)
	client.AddHook(exportCommandHook{
		before:         func(cmd redis.Cmder) error { t.Fatalf("unexpected %s", cmd.Name()); return nil },
		beforePipeline: func([]redis.Cmder) error { t.Fatal("unexpected pipeline"); return nil },
	})
	for _, ttl := range []int64{-2, 0, 9223372037, 1<<63 - 1} {
		n, err := SetKeysTTL(ctx, client, []string{"a"}, ttl)
		if n != 0 || RedisErrorCode(err) != "invalid" || RedisErrorCode(SetTTL(ctx, client, "a", ttl)) != "invalid" ||
			RedisErrorCode(CreateKey(ctx, client, config.CreateKeyRequest{Key: "a", Type: "string", TTL: ttl})) != "invalid" {
			t.Fatalf("accepted invalid TTL %d", ttl)
		}
	}
}

func TestPersistIdempotentButMissingKeyNeverSucceeds(t *testing.T) {
	ctx, client := t.Context(), testRedisClient(t)
	if err := client.Set(ctx, "a", "value", time.Hour).Err(); err != nil {
		t.Fatal(err)
	}
	for _, ttl := range []int64{-1, -1, 123} {
		if err := SetTTL(ctx, client, "a", ttl); err != nil {
			t.Fatal(err)
		}
		if err := SetTTL(ctx, client, "gone", ttl); RedisErrorCode(err) != "conflict" {
			t.Fatalf("missing key: %v", err)
		}
		if n, err := SetKeysTTL(ctx, client, []string{"gone"}, ttl); n != 0 || err != nil {
			t.Fatalf("missing: %d %v", n, err)
		}
	}
}

func TestRenameKeysPrefixDoesNotOverwriteConcurrentWriter(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)
	writer := redis.NewClient(&redis.Options{Addr: client.Options().Addr})
	defer writer.Close()
	if err := client.Set(ctx, "old:k", "source", 0).Err(); err != nil {
		t.Fatal(err)
	}
	client.AddHook(pipelineHook{before: func(cmds []redis.Cmder) {
		for _, cmd := range cmds {
			if cmd.Name() == "rename" || cmd.Name() == "renamenx" {
				if err := writer.Set(ctx, "new:k", "concurrent", 0).Err(); err != nil {
					t.Fatal(err)
				}
			}
		}
	}})
	if n, err := RenameKeysPrefix(ctx, client, []string{"old:k"}, "old:", "new:"); err != nil || n != 0 {
		t.Fatalf("rename = %d, %v", n, err)
	}
	if value := writer.Get(ctx, "new:k").Val(); value != "concurrent" {
		t.Fatalf("concurrent target overwritten: %q", value)
	}
}

func TestCreateKeyAtomicallyInitializesValueAndTTL(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)
	req := config.CreateKeyRequest{
		Key:   "session:1",
		Type:  "hash",
		Field: "token",
		Value: "abc",
		TTL:   30,
	}
	if err := CreateKey(ctx, client, req); err != nil {
		t.Fatal(err)
	}
	value, err := client.HGet(ctx, req.Key, req.Field).Result()
	if err != nil || value != req.Value {
		t.Fatalf("hash value = %q, err=%v", value, err)
	}
	ttl, err := client.TTL(ctx, req.Key).Result()
	if err != nil || ttl != 30*time.Second {
		t.Fatalf("TTL = %s, err=%v", ttl, err)
	}
}

func TestCreateKeyExistingTargetRemainsUnchanged(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)
	if err := client.Set(ctx, "existing", "original", 0).Err(); err != nil {
		t.Fatal(err)
	}
	err := CreateKey(ctx, client, config.CreateKeyRequest{
		Key:         "existing",
		Type:        "string",
		StringValue: "replacement",
		TTL:         10,
	})
	if !errors.Is(err, errKeyAlreadyExists) {
		t.Fatalf("expected existing key error, got %v", err)
	}
	value, err := client.Get(ctx, "existing").Result()
	if err != nil || value != "original" {
		t.Fatalf("existing value changed to %q, err=%v", value, err)
	}
	ttl, err := client.TTL(ctx, "existing").Result()
	if err != nil || ttl != -1 {
		t.Fatalf("existing TTL changed to %s, err=%v", ttl, err)
	}
}

func TestScanClusterPageAcrossMasters(t *testing.T) {
	ctx := context.Background()
	first := testRedisClient(t)
	second := testRedisClient(t)

	for _, key := range []string{"alpha", "bravo", "charlie"} {
		if err := first.Set(ctx, key, "1", 0).Err(); err != nil {
			t.Fatal(err)
		}
	}
	for _, key := range []string{"delta", "echo", "foxtrot"} {
		if err := second.Set(ctx, key, "1", 0).Err(); err != nil {
			t.Fatal(err)
		}

	}
	masters := []clusterScanMaster{
		{addr: "first", client: first},
		{addr: "second", client: second},
	}
	state := &clusterScanState{pattern: "*", seen: make(map[string]struct{})}

	var all []string
	for pageNumber := 0; pageNumber < 10; pageNumber++ {
		page, complete, err := scanClusterPage(ctx, state, masters, 2)
		if err != nil {
			t.Fatal(err)
		}
		if len(page) > 2 {
			t.Fatalf("page %d contains %d keys", pageNumber, len(page))
		}
		all = append(all, page...)
		if complete {
			break
		}
	}

	sort.Strings(all)
	want := []string{"alpha", "bravo", "charlie", "delta", "echo", "foxtrot"}
	if !reflect.DeepEqual(all, want) {
		t.Fatalf("keys across pages = %v, want %v", all, want)
	}
}

func TestScanClusterPagePreservesPendingKeys(t *testing.T) {
	state := &clusterScanState{
		pattern:     "*",
		masterIndex: 1,
		pending:     []string{"one", "two", "three"},
		seen:        make(map[string]struct{}),
	}
	masters := []clusterScanMaster{{addr: "already-scanned"}}

	first, complete, err := scanClusterPage(context.Background(), state, masters, 2)
	if err != nil {
		t.Fatal(err)
	}
	if complete || !reflect.DeepEqual(first, []string{"one", "two"}) {
		t.Fatalf("first page = %v complete=%v", first, complete)
	}
	second, complete, err := scanClusterPage(context.Background(), state, masters, 2)
	if err != nil {
		t.Fatal(err)
	}
	if !complete || !reflect.DeepEqual(second, []string{"three"}) {
		t.Fatalf("second page = %v complete=%v", second, complete)
	}
}

func TestClusterScanTokenIsSingleUse(t *testing.T) {
	state := &clusterScanState{pattern: "*", seen: make(map[string]struct{})}
	token := storeClusterScanState(state)

	if got := takeClusterScanState(token); got != state {
		t.Fatal("stored cluster scan state was not returned")
	}
	if got := takeClusterScanState(token); got != nil {
		t.Fatal("cluster scan token was consumed more than once")
	}
}

func TestDeleteKeysBatchAcrossChunks(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)

	keys := make([]string, 0, 450)
	for i := 0; i < 450; i++ {
		key := fmt.Sprintf("batch:key:%d", i)
		keys = append(keys, key)
		if err := client.Set(ctx, key, "v", 0).Err(); err != nil {
			t.Fatal(err)
		}
	}

	affected, err := DeleteKeys(ctx, client, keys)
	if err != nil {
		t.Fatalf("delete failed: %v", err)
	}
	if affected != 450 {
		t.Fatalf("affected = %d, want 450", affected)
	}
	if size, err := client.DBSize(ctx).Result(); err != nil || size != 0 {
		t.Fatalf("db size = %d, err=%v", size, err)
	}

	// 再删一次，已经不存在的 key 不应算作删除
	if affected, err := DeleteKeys(ctx, client, keys[:3]); err != nil || affected != 0 {
		t.Fatalf("second delete = %d, err=%v", affected, err)
	}
}

func TestSetKeysTTLBatch(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)

	for _, key := range []string{"ttl:a", "ttl:b"} {
		if err := client.Set(ctx, key, "v", 0).Err(); err != nil {
			t.Fatal(err)
		}
	}

	applied, err := SetKeysTTL(ctx, client, []string{"ttl:a", "ttl:b", "ttl:missing"}, 60)
	if err != nil {
		t.Fatalf("set ttl failed: %v", err)
	}
	if applied != 2 {
		t.Fatalf("applied = %d, want 2", applied)
	}
	for _, key := range []string{"ttl:a", "ttl:b"} {
		ttl, err := client.TTL(ctx, key).Result()
		if err != nil || ttl <= 0 || ttl > 60*time.Second {
			t.Fatalf("%s ttl = %s, err=%v", key, ttl, err)
		}
	}

	if applied, err := SetKeysTTL(ctx, client, []string{"ttl:a"}, -1); err != nil || applied != 1 {
		t.Fatalf("persist = %d, err=%v", applied, err)
	}
	if ttl, err := client.TTL(ctx, "ttl:a").Result(); err != nil || ttl != -1*time.Nanosecond && ttl != -1 {
		// go-redis 用 -1 表示没有过期时间
		if int64(ttl) != -1 {
			t.Fatalf("ttl after persist = %s, err=%v", ttl, err)
		}
	}
}

func TestRenameKeysPrefix(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)

	for _, key := range []string{"user:1", "user:2", "other:1"} {
		if err := client.Set(ctx, key, "v", time.Hour).Err(); err != nil {
			t.Fatal(err)
		}
	}

	renamed, err := RenameKeysPrefix(ctx, client, []string{"user:1", "user:2", "other:1"}, "user:", "v2:user:")
	if err != nil {
		t.Fatalf("rename failed: %v", err)
	}
	if renamed != 2 {
		t.Fatalf("renamed = %d, want 2", renamed)
	}
	for _, key := range []string{"v2:user:1", "v2:user:2"} {
		if exists, err := client.Exists(ctx, key).Result(); err != nil || exists != 1 {
			t.Fatalf("%s exists = %d, err=%v", key, exists, err)
		}
		// TTL 必须跟着 key 一起走
		if ttl, err := client.TTL(ctx, key).Result(); err != nil || ttl <= 0 {
			t.Fatalf("%s ttl = %s, err=%v", key, ttl, err)
		}
	}
	if exists, _ := client.Exists(ctx, "user:1").Result(); exists != 0 {
		t.Fatal("old key still exists")
	}
	if exists, _ := client.Exists(ctx, "other:1").Result(); exists != 1 {
		t.Fatal("key without prefix should stay untouched")
	}
}

func TestAddKeysPrefixKeepsNamesTTLAndExistingTargets(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)
	keys := []string{"user:1", "order:2", "无分隔符"}
	for _, key := range append(keys, "test:order:2") {
		if err := client.Set(ctx, key, key, time.Hour).Err(); err != nil {
			t.Fatal(err)
		}
	}
	if n, err := AddKeysPrefix(ctx, client, keys, "  "); n != 0 || err == nil {
		t.Fatal("whitespace prefix was accepted")
	}
	if n, err := AddKeysPrefix(ctx, client, keys, "test:"); err != nil || n != 2 {
		t.Fatalf("added = %d, err = %v", n, err)
	}
	for key, value := range map[string]string{"test:user:1": "user:1", "test:无分隔符": "无分隔符", "test:order:2": "test:order:2", "order:2": "order:2"} {
		if got, err := client.Get(ctx, key).Result(); err != nil || got != value {
			t.Fatalf("%s: got %q, err = %v", key, got, err)
		}
		if ttl, err := client.TTL(ctx, key).Result(); err != nil || ttl <= 0 {
			t.Fatalf("%s: ttl = %s, err = %v", key, ttl, err)
		}
	}
}

func TestRenameKeysPrefixSkipsExistingTarget(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)

	if err := client.Set(ctx, "user:1", "old", 0).Err(); err != nil {
		t.Fatal(err)
	}
	if err := client.Set(ctx, "v2:user:1", "existing", 0).Err(); err != nil {
		t.Fatal(err)
	}

	renamed, err := RenameKeysPrefix(ctx, client, []string{"user:1"}, "user:", "v2:user:")
	if err != nil {
		t.Fatal(err)
	}
	if renamed != 0 {
		t.Fatalf("renamed = %d, want 0", renamed)
	}
	value, err := client.Get(ctx, "v2:user:1").Result()
	if err != nil || value != "existing" {
		t.Fatalf("target was overwritten: %q, err=%v", value, err)
	}
	if exists, _ := client.Exists(ctx, "user:1").Result(); exists != 1 {
		t.Fatal("source key should stay when target exists")
	}
}
