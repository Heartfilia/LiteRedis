package redis

import (
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/redis/go-redis/v9"
)

func TestLoadedValuesMultipleLocations(t *testing.T) {
	ctx, client := t.Context(), testRedisClient(t)
	pipe := client.Pipeline()
	pipe.Set(ctx, "s", "🙂42上海42", 0)
	pipe.HSet(ctx, "h", "x42", "4242", "z", "42")
	pipe.RPush(ctx, "l", "42", "miss", "42")
	pipe.SAdd(ctx, "set", "b42", "a4242")
	pipe.ZAdd(ctx, "z", redis.Z{Member: "42", Score: 42}, redis.Z{Member: "b42", Score: 42})
	pipe.XAdd(ctx, &redis.XAddArgs{Stream: "x", ID: "42-0", Values: []string{"42", "4242", "other", "42"}})
	pipe.Set(ctx, "bad", "42\x00", 0)
	if _, err := pipe.Exec(ctx); err != nil {
		t.Fatal(err)
	}
	var commands []string
	client.AddHook(memoryReportHook{process: func(cmd redis.Cmder) bool {
		commands = append(commands, fmt.Sprint(cmd.Args()))
		return false
	}})
	req := ValueSearchRequest{ID: "many", Query: "42", Keys: []ValueSearchKey{
		{"s", "string"}, {"h", "hash"}, {"l", "list"}, {"set", "set"}, {"z", "zset"}, {"x", "stream"}, {"bad", "string"},
	}}
	result := SearchLoadedValues(ctx, client, req)
	if result.Code != "" || len(result.Rows) != len(req.Keys) {
		t.Fatal(result)
	}
	for i, want := range [][]string{
		{"text::2", "text::6"},
		{"field::2", "value:x42:1", "value:x42:3", "value:z:1"},
		{"index:0:1", "index:2:1"},
		{"member::2", "member::4", "member::2"},
		{"member:42:1", "score:42:1", "member:42:2", "score:b42:1"},
		{"stream_field:42-0:1", "stream_value:42-0 / 42:1", "stream_value:42-0 / 42:3", "stream_value:42-0 / other:1"},
	} {
		row := result.Rows[i]
		if row.State != "match" || row.MatchCount != len(want) || len(row.Additional) != len(want)-1 {
			t.Fatal(row)
		}
		for j, hit := range append([]ValueSearchMatch{row.ValueSearchMatch}, row.Additional...) {
			if got := fmt.Sprintf("%s:%s:%d", hit.Kind, hit.Location, hit.Offset); got != want[j] || hit.Match != "42" || hit.Anchor == "" {
				t.Fatalf("%s match %d: %+v, want %s", row.Key, j, hit, want[j])
			}
		}
	}
	if result.Rows[2].Additional[0].Anchor == result.Rows[2].Anchor || result.Rows[1].Additional[0].Anchor != result.Rows[1].Anchor {
		t.Fatal("row identity lost")
	}
	if bad := result.Rows[6]; bad.State != "binary" || bad.MatchCount != 0 || bad.Additional != nil {
		t.Fatal(bad)
	}
	// Query text must have no effect on the Redis reads for the same data.
	matchedCommands := commands
	commands = nil
	req.Query = "absent"
	other := SearchLoadedValues(ctx, client, req)
	if other.Code != "" || !slices.Equal(matchedCommands, commands) {
		t.Fatalf("read sequence changed: %v vs %v", matchedCommands, commands)
	}
	t.Logf("six types + binary: same %d commands with and without matches", len(commands))
}

func TestValueMatchesLiteralUnicodeAndNonOverlap(t *testing.T) {
	for _, test := range []struct{ query, text string }{
		{"aa", "aaaaa"}, {"aba", "abababababa"}, {".*[", "a.*[.*[b"}, {"上海", "🙂上海\r\n上海"},
		{"k", "kKK"}, {"Σς", "ςσΣΣΣς"}, {"s", "ſSSs"}, {"aab", "aaaaabaabaab"}, {"Kk", "KKkkK"},
		{"ab", "bc"}, {"🐈", "a🐈🐈\n🐈"}, {"a\nb", "a\nbA\nB"}, {"x", ""},
	} {
		for _, sensitive := range []bool{false, true} {
			pattern := regexp.QuoteMeta(test.query)
			if !sensitive {
				pattern = "(?i)" + pattern
			}
			want := regexp.MustCompile(pattern).FindAllStringIndex(test.text, -1)
			row := ValueSearchRow{Type: "string", State: "miss"}
			m := valueMatches{row: &row, pattern: newValuePattern(test.query, sensitive)}
			m.searchPair("", test.text)
			if len(want) != row.MatchCount || (row.State == "match") != (len(want) > 0) {
				t.Fatal(test, sensitive, row, want)
			}
			hits := append([]ValueSearchMatch{row.ValueSearchMatch}, row.Additional...)
			for i, span := range want {
				hit := hits[i]
				if hit.Match != test.text[span[0]:span[1]] || hit.Offset != 1+utf8.RuneCountInString(test.text[:span[0]]) || hit.Before+hit.Match+hit.After != test.text {
					t.Fatal(test, sensitive, hit, want)
				}
			}
		}
	}
}

func TestValueMatchesCountAndSizeCaps(t *testing.T) {
	for _, tc := range []struct {
		query string
		total int
		kept  int
	}{
		{"x", 128 << 10, 20}, {strings.Repeat("<", 512), 128, 1},
	} {
		row := ValueSearchRow{Type: "string", State: "miss"}
		m := valueMatches{row: &row, pattern: newValuePattern(tc.query, true)}
		m.searchPair("", strings.Repeat(tc.query, tc.total))
		hits := append([]ValueSearchMatch{row.ValueSearchMatch}, row.Additional...)
		encoded, err := json.Marshal(hits)
		if err != nil || row.State != "match" || row.MatchCount != tc.total || len(hits) != tc.kept || len(encoded) > maxValueMatchBytes {
			t.Fatal(row.MatchCount, len(hits), len(encoded), err)
		}
		for i, hit := range hits {
			if hit.Offset != i*len(tc.query)+1 || hit.Match != tc.query {
				t.Fatal(i, hit)
			}
		}
		t.Logf("total=%d retained=%d excerpt JSON=%d bytes", tc.total, len(hits), len(encoded))
	}
	// Longest location and context with JSON escaping must still fit once.
	row := ValueSearchRow{Type: "hash", State: "miss"}
	query := strings.Repeat("<", 512)
	m := valueMatches{row: &row, pattern: newValuePattern(query, false)}
	m.searchPair(strings.Repeat("&", 100), strings.Repeat(">", 40000)+query+strings.Repeat("&", 200))
	if row.State != "match" || row.Offset != 40001 || row.MatchCount != 1 || m.used+1 > maxValueMatchBytes {
		t.Fatal(row.State, row.MatchCount, m.used)
	}
}
