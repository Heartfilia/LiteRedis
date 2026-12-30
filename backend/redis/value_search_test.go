package redis

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"LiteRedis/backend/config"

	"github.com/redis/go-redis/v9"
)

func TestLoadedValuesSixTypesAndLocations(t *testing.T) {
	ctx, client := t.Context(), testRedisClient(t)
	pipe := client.Pipeline()
	pipe.Set(ctx, "s", "甲🙂上海.a* 后文", time.Minute)
	pipe.HSet(ctx, "h", "addr", "上海.A*", "private", "not in response")
	pipe.HSet(ctx, "hf", "上海.A*", "not in response")
	pipe.RPush(ctx, "l", "elsewhere", "上海.A*")
	pipe.SAdd(ctx, "set", "上海.A*")
	pipe.ZAdd(ctx, "z", redis.Z{Score: 3.125, Member: "上海.A*"})
	pipe.XAdd(ctx, &redis.XAddArgs{Stream: "x", ID: "5-0", Values: []string{"addr", "上海.A*"}})
	pipe.XAdd(ctx, &redis.XAddArgs{Stream: "xf", ID: "6-0", Values: []string{"上海.A*", "not in response"}})
	pipe.Set(ctx, "上海.A*", "上海xxaaa", 0)
	if _, err := pipe.Exec(ctx); err != nil {
		t.Fatal(err)
	}
	keys := []ValueSearchKey{{"s", "string"}, {"h", "hash"}, {"hf", "hash"}, {"l", "list"}, {"set", "set"}, {"z", "zset"}, {"x", "stream"}, {"xf", "stream"}, {"上海.A*", "string"}}
	client.AddHook(memoryReportHook{process: func(cmd redis.Cmder) bool {
		switch cmd.Name() {
		case "type", "strlen", "getrange", "memory", "pttl", "hlen", "hscan", "llen", "lrange", "scard", "sscan", "zcard", "zrange", "xlen", "xrevrange", "xrange":
		default:
			t.Fatalf("unexpected command %s", cmd.Name())
		}
		return false
	}})
	req := ValueSearchRequest{ID: "test", Query: "上海.A*", Keys: keys}
	r := SearchLoadedValues(ctx, client, req)
	if r.Code != "" || len(r.Rows) != len(keys) {
		t.Fatal(r)
	}
	for i, expected := range []string{"text:", "value:addr", "field:", "index:1", "member:", "member:3.125", "stream_value:5-0 / addr", "stream_field:6-0"} {
		row := r.Rows[i]
		if row.State != "match" || row.Key != keys[i].Name || row.Kind+":"+row.Location != expected {
			t.Fatalf("row %d: %+v, expected %s", i, row, expected)
		}
	}
	for i, want := range map[int]string{0: "f6602a5b", 1: "550366fc", 3: "545958d9", 4: "aca7198d", 5: "c94e393a", 6: "724bda7", 8: ""} {
		if r.Rows[i].Anchor != want {
			t.Fatalf("row %d: got anchor %q, want %q", i, r.Rows[i].Anchor, want)
		}
	}
	if s := r.Rows[0]; s.Match != "上海.a*" || s.Offset != 3 || s.Before != "甲🙂" || s.After != " 后文" || r.Rows[8].State != "miss" {
		t.Fatal(r.Rows)
	}
	if data, _ := json.Marshal(r); strings.Contains(string(data), "not in response") {
		t.Fatal("exposed nonmatching values")
	}
	req.CaseSensitive = true
	req.Keys = keys[:1]
	if got := SearchLoadedValues(ctx, client, req); got.Rows[0].State != "miss" {
		t.Fatal(got)
	}
	req.Query, req.Keys = "3.125", keys[5:6]
	if got := SearchLoadedValues(ctx, client, req); got.Rows[0].Kind != "score" || got.Rows[0].Location != "上海.A*" {
		t.Fatal(got)
	}
	// Do not search manufactured row identities, checkmarks or stream IDs.
	for i, term := range map[int]string{0: "$", 3: "1", 4: "✓", 6: "5-0"} {
		req.Query, req.Keys = term, keys[i:i+1]
		if got := SearchLoadedValues(ctx, client, req); got.Rows[0].State != "miss" {
			t.Fatal(got)
		}
	}
}

func TestLoadedValuesLimitsBinaryAndMissing(t *testing.T) {
	valueMaxBytes := ValueLimits("").PerKey
	ctx, client := t.Context(), testRedisClient(t)
	pipe := client.Pipeline()
	pipe.Set(ctx, "huge", strings.Repeat("x", valueMaxBytes+1), 0)
	pipe.Set(ctx, "exact", strings.Repeat("x", valueMaxBytes-1)+"!", 0)
	pipe.Set(ctx, "bad", "!\xff", 0)
	pipe.Set(ctx, "changed", "!", 0)
	pipe.HSet(ctx, "mixed", "a", "!", "b", "\x00")
	pipe.Set(ctx, "snippet", strings.Repeat("界", 150)+"!"+strings.Repeat("文", 150), 0)
	pipe.Set(ctx, "empty", "", 0)
	for i := 0; i <= valueMaxItems; i++ {
		pipe.RPush(ctx, "long", "!")
	}
	if _, err := pipe.Exec(ctx); err != nil {
		t.Fatal(err)
	}
	client.AddHook(memoryReportHook{process: func(cmd redis.Cmder) bool {
		if cmd.Name() == "getrange" && (cmd.Args()[1] == "huge" || cmd.Args()[1] == "changed" || cmd.Args()[3].(int64) < 0 || cmd.Args()[3].(int64) >= int64(valueMaxBytes)) {
			t.Fatal("invalid range", cmd.Args())
		}
		if cmd.Name() == "lrange" || cmd.Name() == "get" {
			t.Fatalf("unnecessary read: %s", cmd.Name())
		}
		return false
	}})
	keys := []ValueSearchKey{{"huge", "string"}, {"exact", "string"}, {"bad", "string"}, {"changed", "hash"}, {"mixed", "hash"}, {"gone", "list"}, {"long", "list"}, {"snippet", "string"}, {"empty", "string"}}
	r := SearchLoadedValues(ctx, client, ValueSearchRequest{ID: "test", Query: "!", Keys: keys})
	if len(r.Rows) != len(keys) {
		t.Fatal(r)
	}
	for i, want := range []string{"limit", "match", "binary", "changed", "binary", "missing", "limit", "match", "miss"} {
		if row := r.Rows[i]; row.State != want || (want != "match" && row.Match != "") {
			t.Fatalf("%d: %+v want %s", i, row, want)
		}
	}
	if r.Rows[1].Offset != valueMaxBytes || r.Rows[7].Offset != 151 || utf8.RuneCountInString(r.Rows[7].Before) != 29 || utf8.RuneCountInString(r.Rows[7].After) != 43 {
		t.Fatal(r.Rows)
	}
}

func TestLoadedValuesPagedListAndRawBudget(t *testing.T) {
	valueMaxBytes := ValueLimits("").PerKey
	ctx, client := t.Context(), testRedisClient(t)
	items := make([]any, 600)
	for i := range items {
		items[i] = fmt.Sprintf("A/DB2 item %03d", i)
	}
	if err := client.RPush(ctx, "demo:list", items...).Err(); err != nil {
		t.Fatal(err)
	}
	if err := client.HSet(ctx, "big", "f", strings.Repeat("x", valueMaxBytes)).Err(); err != nil {
		t.Fatal(err)
	}
	// A sampled size can be smaller than the actual payload. Do not publish a
	// match or a miss from the partially read key.
	client.AddHook(memoryReportHook{process: func(cmd redis.Cmder) bool {
		if cmd.Name() == "memory" {
			cmd.(*redis.IntCmd).SetVal(4096)
			return true
		}
		return false
	}})
	r := SearchLoadedValues(ctx, client, ValueSearchRequest{ID: "paged", Query: "item 599", Keys: []ValueSearchKey{{"demo:list", "list"}, {"big", "hash"}}})
	if len(r.Rows) != 2 || r.Rows[0].Location != "599" || r.Rows[0].Anchor != "a226b5ef" || r.Rows[0].Match != "item 599" || r.Rows[1].State != "limit" || r.Rows[1].Anchor != "" {
		t.Fatal(r)
	}
}

func TestLoadedValuesListJumpReadsOneFreshPage(t *testing.T) {
	ctx, client := t.Context(), testRedisClient(t)
	settings := config.DefaultSettings()
	settings.ListLoadCount = 20
	const scope = "jump|0"
	t.Cleanup(func() { InvalidateListChunks(scope, "list") })
	items := make([]any, 600)
	for i := range items {
		items[i] = fmt.Sprintf("item %d", i)
	}
	if err := client.RPush(ctx, "list", items...).Err(); err != nil {
		t.Fatal(err)
	}
	if _, err := GetValue(ctx, client, "list", settings, 0, 0, "", "", scope, "list"); err != nil {
		t.Fatal(err)
	}
	if err := client.LSet(ctx, "list", 199, "fresh").Err(); err != nil {
		t.Fatal(err)
	}
	var ranges []string
	client.AddHook(memoryReportHook{process: func(cmd redis.Cmder) bool {
		switch cmd.Name() {
		case "lrange":
			ranges = append(ranges, fmt.Sprint(cmd.Args()[2:]))
		case "ttl", "llen":
		default:
			t.Fatalf("unexpected command %s", cmd.Name())
		}
		return false
	}})
	for _, start := range []int{180, 580, -1, 1000} {
		page, err := GetValue(ctx, client, "list", settings, 0, start, "", "", scope, "list-window")
		if start < 0 || start >= 1000 {
			if err == nil {
				t.Fatal("accepted invalid offset", start)
			}
			continue
		}
		if err != nil || page.Type != "list" || len(page.ListVal) != 20 || page.NextOffset != start+20 || page.HasMore != (start == 180) ||
			(start == 180 && page.ListVal[19] != "fresh") || (start == 580 && page.ListVal[19] != "item 599") {
			t.Fatal(page, err)
		}
	}
	if fmt.Sprint(ranges) != "[[180 199] [580 599]]" {
		t.Fatal(ranges)
	}
}

func TestLoadedValuesNoUnsafeFallback(t *testing.T) {
	client := testRedisClient(t)
	ctx := t.Context()
	client.HSet(ctx, "denied", "field", "private")
	client.Set(ctx, "visible", "text", 0)
	client.AddHook(memoryReportHook{process: func(cmd redis.Cmder) bool {
		switch cmd.Name() {
		case "memory":
			cmd.SetErr(metricDenied{})
			return true
		case "hscan", "hgetall":
			t.Fatal("read without memory screening")
		}
		return false
	}})
	req := ValueSearchRequest{ID: "test", Query: "text", Keys: []ValueSearchKey{{"denied", "hash"}, {"visible", "string"}}}
	r := SearchLoadedValues(ctx, client, req)
	if len(r.Rows) != 2 || r.Rows[0].State != "denied" || r.Rows[1].State != "match" {
		t.Fatal(r)
	}
	client.AddHook(exportCommandHook{beforePipeline: func([]redis.Cmder) error { return io.ErrUnexpectedEOF }})
	if got := SearchLoadedValues(ctx, client, req); got.Code != "failed" || got.Rows != nil {
		t.Fatal(got)
	}
}

func TestLoadedValuesValidationAndCancel(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	key := ValueSearchKey{"key", "string"}
	req := ValueSearchRequest{ID: "test", Keys: []ValueSearchKey{key}, Query: "ok"}
	for _, q := range []string{"", "  ", strings.Repeat("界", 171), "\xff"} {
		bad := req
		bad.Query = q
		if r := SearchLoadedValues(ctx, nil, bad); r.Code != "invalid" {
			t.Fatal(r)
		}
	}
	for _, keys := range [][]ValueSearchKey{nil, {key, key}, {{"", "string"}}, {{strings.Repeat("a", 4097), "string"}}, {{"\uFFFD", "string"}}, make([]ValueSearchKey, ValueLimits("").Batch+1)} {
		bad := req
		bad.Keys = keys
		if r := SearchLoadedValues(ctx, nil, bad); r.Code != "invalid" {
			t.Fatal(r)
		}
	}
	cancel()
	if r := SearchLoadedValues(ctx, nil, req); r.Code != "stopped" || r.Rows != nil {
		t.Fatal(r)
	}
	client := testRedisClient(t)
	ctx, stop := context.WithCancel(t.Context())
	defer stop()
	var calls int
	client.AddHook(exportCommandHook{beforePipeline: func([]redis.Cmder) error { calls++; stop(); return ctx.Err() }})
	if r := SearchLoadedValues(ctx, client, req); r.Code != "stopped" || calls != 1 || r.Rows != nil {
		t.Fatal(r, calls)
	}
}
