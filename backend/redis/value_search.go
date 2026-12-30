package redis

import (
	"context"
	"errors"
	"hash/crc32"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/redis/go-redis/v9"
)

const valueMaxItems = 1000

type ValueSearchKey struct {
	Name string `json:"name"`
	Type string `json:"type"`
}

type ValueSearchRequest struct {
	ID            string           `json:"id"`
	Keys          []ValueSearchKey `json:"keys"`
	Query         string           `json:"query"`
	CaseSensitive bool             `json:"case_sensitive"`
	Environment   string           `json:"environment"`
	Confirmed     bool             `json:"confirmed"`
	Total         int              `json:"total"`
	Offset        int              `json:"offset"`
}

func (r ValueSearchRequest) Valid() bool {
	if r.ID == "" || len(r.ID) > 128 || len(r.Keys) == 0 || len(r.Keys) > ValueLimits(r.Environment).Batch ||
		len(r.Query) > 512 || !utf8.ValidString(r.Query) || strings.TrimSpace(r.Query) == "" {
		return false
	}
	seen := make(map[string]bool, len(r.Keys))
	for _, key := range r.Keys {
		if len(key.Name) == 0 || len(key.Name) > 4096 || len(key.Type) > 128 || seen[key.Name] ||
			!utf8.ValidString(key.Name) || strings.ContainsRune(key.Name, utf8.RuneError) {
			return false
		}
		seen[key.Name] = true
	}
	return true
}

// Keep the first excerpt inline for existing callers. Additional contains only
// the following locations, in search order. MatchCount includes omitted hits.
type ValueSearchRow struct {
	Key        string `json:"key"`
	Type       string `json:"type"`
	State      string `json:"state"`
	MatchCount int    `json:"match_count,omitempty"`
	ValueSearchMatch
	Additional []ValueSearchMatch `json:"additional,omitempty"`
}

type ValueSearchMatch struct {
	Kind     string `json:"kind,omitempty"`
	Location string `json:"location,omitempty"`
	Offset   int    `json:"offset,omitempty"`
	Before   string `json:"before,omitempty"`
	Match    string `json:"match,omitempty"`
	After    string `json:"after,omitempty"`
	Anchor   string `json:"anchor,omitempty"`
}

// A compact UI consistency check for the editor's already loaded rows. Both
// parts have passed the NUL check. Never use this for write authorization.
func searchAnchor(identity, value string) string {
	return strconv.FormatUint(uint64(crc32.ChecksumIEEE([]byte(identity+"\x00"+value))), 16)
}

type ValueSearchResult struct {
	Code      string           `json:"code,omitempty"`
	Rows      []ValueSearchRow `json:"rows,omitempty"`
	ReadBytes int64            `json:"read_bytes"`
	DelayMS   int64            `json:"delay_ms"`
}

func valueReadState(err error) string {
	if errors.Is(err, redis.Nil) {
		return "missing"
	}
	if RedisErrorCode(err) == "permission_denied" {
		return "denied"
	}
	if strings.HasPrefix(err.Error(), "WRONGTYPE") {
		return "changed"
	}
	return "read_failed"
}

func valueSearchFailure(ctx context.Context) ValueSearchResult {
	if errors.Is(ctx.Err(), context.Canceled) {
		return ValueSearchResult{Code: "stopped"}
	}
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		return ValueSearchResult{Code: "timeout"}
	}
	return ValueSearchResult{Code: "failed"}
}

// Search only the explicit, already loaded names. Never pass the query to
// Redis. Check type and size before requesting content, including on retries.
func SearchLoadedValues(ctx context.Context, client redis.UniversalClient, req ValueSearchRequest) ValueSearchResult {
	if !req.Valid() {
		return ValueSearchResult{Code: "invalid"}
	}
	if ctx.Err() != nil {
		return valueSearchFailure(ctx)
	}
	pattern := newValuePattern(req.Query, req.CaseSensitive)
	valueMaxBytes := ValueLimits(req.Environment).PerKey
	rows := make([]ValueSearchRow, len(req.Keys))
	types := make([]*redis.StatusCmd, len(rows))
	sizes := make([]*redis.IntCmd, len(rows))
	pipe := client.Pipeline()
	for i, key := range req.Keys {
		rows[i] = ValueSearchRow{Key: key.Name, Type: key.Type}
		types[i] = pipe.Type(ctx, key.Name)
	}
	if _, err := pipe.Exec(ctx); ctx.Err() != nil || !optionalMetricError(err) {
		return valueSearchFailure(ctx)
	}
	for i, cmd := range types {
		row := &rows[i]
		kind, err := cmd.Result()
		switch {
		case err != nil:
			row.State = valueReadState(err)
		case kind == "none":
			row.State = "missing"
		case kind == "":
			row.State = "incomplete"
		case kind != row.Type:
			row.State = "changed"
		case kind == "string":
			sizes[i] = pipe.StrLen(ctx, row.Key)
		case kind == "hash" || kind == "list" || kind == "set" || kind == "zset" || kind == "stream":
			// A single member can be very large even when cardinality is low.
			sizes[i] = pipe.MemoryUsage(ctx, row.Key)
		default:
			row.State = "unsupported"
		}
	}
	if _, err := pipe.Exec(ctx); ctx.Err() != nil || !optionalMetricError(err) {
		return valueSearchFailure(ctx)
	}
	texts := make([]*redis.StringCmd, len(rows))
	lengths := make([]*redis.IntCmd, len(rows))
	for i, cmd := range sizes {
		if cmd == nil {
			continue
		}
		row := &rows[i]
		size, err := cmd.Result()
		switch {
		case err != nil:
			row.State = valueReadState(err)
			if row.Type != "string" && row.State == "read_failed" && optionalMetricError(err) {
				row.State = "no_memory"
			}
		case size < 0 || (row.Type != "string" && size == 0):
			row.State = "incomplete"
		case row.Type == "string" && size <= int64(valueMaxBytes):
			// Even a concurrent replacement cannot turn this into an unbounded GET.
			texts[i] = pipe.GetRange(ctx, row.Key, 0, max(0, size-1))
			lengths[i] = pipe.StrLen(ctx, row.Key)
			types[i] = pipe.Type(ctx, row.Key)
		case row.Type == "string" || size > 2*int64(valueMaxBytes):
			row.State = "limit"
		}
	}
	if _, err := pipe.Exec(ctx); ctx.Err() != nil || !optionalMetricError(err) {
		return valueSearchFailure(ctx)
	}
	for i := range rows {
		if ctx.Err() != nil {
			return valueSearchFailure(ctx)
		}
		row := &rows[i]
		if row.State != "" {
			continue
		}
		if texts[i] == nil {
			row.searchCollection(ctx, client, pattern, valueMaxBytes)
			continue
		}
		text, err := texts[i].Result()
		switch {
		case err != nil:
			row.State = valueReadState(err)
		case lengths[i].Err() != nil || types[i].Err() != nil:
			row.State = "incomplete"
		case types[i].Val() == "none":
			row.State = "missing"
		case types[i].Val() != row.Type || lengths[i].Val() != sizes[i].Val() || int64(len(text)) != sizes[i].Val():
			row.State = "changed"
		case !utf8.ValidString(text) || strings.ContainsRune(text, 0):
			row.State = "binary"
		default:
			row.State = "miss"
			collector := valueMatches{row: row, pattern: pattern}
			collector.searchPair("", text)
		}
	}
	if ctx.Err() != nil {
		return valueSearchFailure(ctx)
	}
	return ValueSearchResult{Rows: rows}
}

func (row *ValueSearchRow) searchCollection(ctx context.Context, client redis.UniversalClient, pattern *valuePattern, valueMaxBytes int) {
	// MEMORY is an estimate. The paged reader also checks raw bytes, item
	// count and consistency, including duplicate Stream fields.
	info, err := exportKeyInfo(ctx, client, row.Key)
	if err != nil {
		row.State = valueReadState(err)
		return
	}
	if info.Type != row.Type {
		row.State = "changed"
		return
	}
	entry, err := readKeyWithInfo(ctx, client, info, valueMaxBytes+len(row.Key), valueMaxItems)
	if err != nil {
		row.State = "incomplete"
		if errors.Is(err, errValueBudget) {
			row.State = "limit"
		} else if RedisErrorCode(err) == "permission_denied" {
			row.State = "denied"
		}
		return
	}
	snapshot := snapshotRows(entry)
	if snapshot.State != "ok" {
		row.State = snapshot.State
		return
	}
	for _, pair := range snapshot.Rows {
		if strings.ContainsRune(pair[0], 0) || strings.ContainsRune(pair[1], 0) {
			row.State = "binary"
			return
		}
	}
	row.State = "miss"
	collector := valueMatches{row: row, pattern: pattern}
	for _, pair := range snapshot.Rows {
		if ctx.Err() != nil {
			return
		}
		collector.searchPair(pair[0], pair[1])
	}
}

func searchExcerpt(s string, count int, tail bool) string {
	i := 0
	for range count {
		if i == len(s) {
			return s
		}
		var n int
		if tail {
			_, n = utf8.DecodeLastRuneInString(s[:len(s)-i])
		} else {
			_, n = utf8.DecodeRuneInString(s[i:])
		}
		i += n
	}
	if i == len(s) {
		return s
	}
	if tail {
		return "…" + s[len(s)-i:]
	}
	return s[:i] + "…"
}
