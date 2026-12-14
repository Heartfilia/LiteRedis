package redis

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"LiteRedis/backend/config"

	goredis "github.com/redis/go-redis/v9"
)

// Keep this fixture independent from the wire structs: a broken encoder and
// decoder must not be able to agree on a lossy representation unnoticed.
func seedBinaryExportKeys(t *testing.T, client *goredis.Client) []string {
	t.Helper()
	ctx := context.Background()
	invalid := string([]byte{0xff, 0x80, 0xc0, 0xaf})
	values := []string{"", "nul\x00value", "中文🙂", invalid, "\x00\n\r\t\"\\"}
	keys := []string{"", "hash\x00" + invalid, "列表🙂", "set\x00", "zset" + invalid, "stream\x00中文"}
	pipe := client.Pipeline()
	pipe.Set(ctx, keys[0], strings.Join(values, "|"), 0)
	for i, field := range values {
		pipe.HSet(ctx, keys[1], field, values[len(values)-1-i])
	}
	for _, value := range values {
		pipe.RPush(ctx, keys[2], value)
		pipe.SAdd(ctx, keys[3], value)
	}
	for i, member := range values {
		pipe.ZAdd(ctx, keys[4], goredis.Z{Member: member, Score: []float64{-123.5, -0.25, 0, 1.125, 1e100}[i]})
	}
	pipe.XAdd(ctx, &goredis.XAddArgs{Stream: keys[5], ID: "1-0", Values: map[string]interface{}{
		"": invalid, "nul\x00field": "", invalid: "中文🙂", "中文": "v\x00\xff",
	}})
	pipe.XAdd(ctx, &goredis.XAddArgs{Stream: keys[5], ID: "1-9", Values: map[string]interface{}{"f": "\n\r\t"}})
	for i, key := range keys {
		if i%2 == 0 {
			pipe.Expire(ctx, key, time.Duration(3600+i)*time.Second)
		}
	}
	if _, err := pipe.Exec(ctx); err != nil {
		t.Fatal(err)
	}
	return keys
}

func TestBinaryExportJSONRedisRoundTrip(t *testing.T) {
	ctx := context.Background()
	src := testRedisClient(t)
	keys := seedBinaryExportKeys(t, src)
	want := make([]config.ExportedKey, 0, len(keys))
	for _, key := range keys {
		entry, err := ReadKeyForExport(ctx, src, key)
		if err != nil {
			t.Fatalf("read source %q: %v", key, err)
		}
		want = append(want, entry)
	}
	var streamed bytes.Buffer
	if err := ExportKeysToWriter(ctx, src, keys, "json", &streamed, 0); err != nil {
		t.Fatal(err)
	}
	formatted, err := FormatExportJSON(want)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name string
		data []byte
	}{{"writer", streamed.Bytes()}, {"format", formatted}} {
		t.Run(tc.name, func(t *testing.T) {
			assertBinaryExportWire(t, tc.data, want)
			parsed, err := ParseExportJSON(tc.data)
			if err != nil {
				t.Fatalf("parse binary export: %v", err)
			}
			if !reflect.DeepEqual(parsed, want) {
				t.Fatalf("parsed bytes changed:\n got %#v\nwant %#v", parsed, want)
			}
			dst := testRedisClient(t)
			for i, entry := range parsed {
				written, err := WriteExportedKey(ctx, dst, entry, false)
				if err != nil || !written {
					t.Fatalf("write %q: written=%v err=%v", entry.Key, written, err)
				}
				got, err := ReadKeyForExport(ctx, dst, entry.Key)
				if err != nil || !reflect.DeepEqual(got, want[i]) {
					t.Fatalf("round trip %q: err=%v\n got %#v\nwant %#v", entry.Key, err, got, want[i])
				}
			}
		})
	}
}

func assertBinaryExportWire(t *testing.T, data []byte, want []config.ExportedKey) {
	t.Helper()
	if !utf8.Valid(data) {
		t.Fatal("export JSON is not valid UTF-8")
	}
	var file struct {
		Format  string                       `json:"format"`
		Version int                          `json:"version"`
		Keys    []map[string]json.RawMessage `json:"keys"`
	}
	if err := json.Unmarshal(data, &file); err != nil {
		t.Fatal(err)
	}
	if file.Format != "literedis" || file.Version != 2 || len(file.Keys) != len(want) {
		t.Fatalf("unexpected envelope: format=%q version=%d keys=%d", file.Format, file.Version, len(file.Keys))
	}
	byteValue := func(raw json.RawMessage, expected string) {
		t.Helper()
		var object map[string]json.RawMessage
		if err := json.Unmarshal(raw, &object); err != nil || len(object) != 2 {
			t.Fatalf("byte field must be {encoding,data}, got %s: %v", raw, err)
		}
		var encoding, text string
		if err := json.Unmarshal(object["encoding"], &encoding); err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(object["data"], &text); err != nil {
			t.Fatal(err)
		}
		decoded := text
		switch encoding {
		case "utf8":
			if !utf8.ValidString(expected) {
				t.Fatalf("invalid UTF-8 encoded as text: %q", expected)
			}
		case "base64":
			value, err := base64.StdEncoding.DecodeString(text)
			if err != nil {
				t.Fatal(err)
			}
			decoded = string(value)
		default:
			t.Fatalf("unknown encoding %q", encoding)
		}
		if decoded != expected {
			t.Fatalf("wire bytes = %q, want %q", decoded, expected)
		}
	}
	fields := func(raw json.RawMessage, expected map[string]string) {
		t.Helper()
		var pairs []struct {
			Field json.RawMessage `json:"field"`
			Value json.RawMessage `json:"value"`
		}
		if err := json.Unmarshal(raw, &pairs); err != nil || len(pairs) != len(expected) {
			t.Fatalf("fields must be a pair array: %s (%v)", raw, err)
		}
		seen := make(map[string]bool)
		for _, pair := range pairs {
			var field struct{ Encoding, Data string }
			if err := json.Unmarshal(pair.Field, &field); err != nil {
				t.Fatal(err)
			}
			name := field.Data
			if field.Encoding == "base64" {
				decoded, err := base64.StdEncoding.DecodeString(field.Data)
				if err != nil {
					t.Fatal(err)
				}
				name = string(decoded)
			}
			value, ok := expected[name]
			if !ok || seen[name] {
				t.Fatalf("unknown or repeated field %q", name)
			}
			seen[name] = true
			byteValue(pair.Field, name)
			byteValue(pair.Value, value)
		}
	}
	for i, entry := range want {
		wire := file.Keys[i]
		byteValue(wire["key"], entry.Key)
		switch entry.Type {
		case "string":
			byteValue(wire["string"], entry.String)
		case "hash":
			fields(wire["hash"], entry.Hash)
		case "list", "set":
			expected := entry.List
			if entry.Type == "set" {
				expected = entry.Set
			}
			var values []json.RawMessage
			if err := json.Unmarshal(wire[entry.Type], &values); err != nil || len(values) != len(expected) {
				t.Fatalf("invalid %s array: %v", entry.Type, err)
			}
			for j, value := range values {
				byteValue(value, expected[j])
			}
		case "zset":
			var values []struct {
				Member json.RawMessage `json:"member"`
				Score  float64         `json:"score"`
			}
			if err := json.Unmarshal(wire["zset"], &values); err != nil || len(values) != len(entry.ZSet) {
				t.Fatalf("invalid zset: %v", err)
			}
			for j, value := range values {
				byteValue(value.Member, entry.ZSet[j].Member)
				if value.Score != entry.ZSet[j].Score {
					t.Fatalf("score = %g, want %g", value.Score, entry.ZSet[j].Score)
				}
			}
		case "stream":
			var values []struct {
				ID     string          `json:"id"`
				Fields json.RawMessage `json:"fields"`
			}
			if err := json.Unmarshal(wire["stream"], &values); err != nil || len(values) != len(entry.Stream) {
				t.Fatalf("invalid stream: %v", err)
			}
			for j, value := range values {
				if value.ID != entry.Stream[j].ID {
					t.Fatalf("stream ID = %q, want %q", value.ID, entry.Stream[j].ID)
				}
				fields(value.Fields, entry.Stream[j].Fields)
			}
		}
	}
}

func TestBinaryExportJSONLegacyCompatibility(t *testing.T) {
	want := []config.ExportedKey{
		{Key: "", Type: "string", TTL: -1, String: ""},
		{Key: "键\x00", Type: "string", TTL: 60, String: "中文🙂\x00"},
		{Key: "h", Type: "hash", TTL: -1, Hash: map[string]string{"": "", "字段": "值\x00"}},
		{Key: "l", Type: "list", TTL: -1, List: []string{"", "列表", "\x00"}},
		{Key: "s", Type: "set", TTL: -1, Set: []string{"", "成员"}},
		{Key: "z", Type: "zset", TTL: -1, ZSet: []config.ZSetMember{{Member: "", Score: -1.25}, {Member: "成员", Score: 2.5}}},
		{Key: "x", Type: "stream", TTL: -1, Stream: []config.StreamEntry{{ID: "2-3", Fields: map[string]string{"": "", "字段": "值"}}}},
	}
	data, err := json.Marshal(want)
	if err != nil {
		t.Fatal(err)
	}
	got, err := ParseExportJSON(data)
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("legacy import: err=%v\n got %#v\nwant %#v", err, got, want)
	}
	client := testRedisClient(t)
	ctx := context.Background()
	for _, entry := range got {
		if written, err := WriteExportedKey(ctx, client, entry, false); err != nil || !written {
			t.Fatalf("legacy write %q: written=%v err=%v", entry.Key, written, err)
		}
		copy, err := ReadKeyForExport(ctx, client, entry.Key)
		if err != nil || !reflect.DeepEqual(copy, entry) {
			t.Fatalf("legacy bytes changed for %q: %#v (%v)", entry.Key, copy, err)
		}
	}
	// A valid surrogate pair is Unicode, not a lone-surrogate error.
	if entries, err := ParseExportJSON([]byte(`[{"key":"emoji","type":"string","ttl":-1,"string":"\ud83d\ude42"}]`)); err != nil || len(entries) != 1 || entries[0].String != "🙂" {
		t.Fatalf("valid surrogate pair rejected: %#v (%v)", entries, err)
	}
}

func TestBinaryExportJSONExplicitByteEncodings(t *testing.T) {
	// Base64 is legal even for bytes that could also be represented as UTF-8.
	cases := []struct{ name, key, value, wantKey, wantValue string }{
		{"empty UTF8", `{"encoding":"utf8","data":""}`, `{"encoding":"utf8","data":""}`, "", ""},
		{"empty base64", `{"encoding":"base64","data":""}`, `{"encoding":"base64","data":""}`, "", ""},
		{"base64 valid UTF8", `{"encoding":"base64","data":"aw=="}`, `{"encoding":"base64","data":"5Lit5paH"}`, "k", "中文"},
		{"base64 arbitrary bytes", `{"encoding":"base64","data":"AP8="}`, `{"encoding":"base64","data":"//79AA=="}`, "\x00\xff", "\xff\xfe\xfd\x00"},
		{"literal replacement rune", `{"encoding":"utf8","data":"�"}`, `{"encoding":"utf8","data":"�"}`, "�", "�"},
		{"escaped literal surrogate text", `{"encoding":"utf8","data":"k"}`, `{"encoding":"utf8","data":"\\ud800"}`, "k", `\ud800`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			entries, err := ParseExportJSON([]byte(binaryExportEnvelope(binaryExportStringEntry(tc.key, tc.value))))
			if err != nil || len(entries) != 1 {
				t.Fatalf("valid bytes rejected: %#v (%v)", entries, err)
			}
			if entries[0].Key != tc.wantKey || entries[0].String != tc.wantValue {
				t.Fatalf("decoded bytes changed: key=%q value=%q", entries[0].Key, entries[0].String)
			}
		})
	}
}

func binaryExportEnvelope(entries string) string {
	return `{"format":"literedis","version":2,"keys":[` + entries + `]}`
}

func binaryExportStringEntry(key, value string) string {
	return `{"key":` + key + `,"type":"string","ttl":-1,"string":` + value + `}`
}

func TestBinaryExportJSONRejectsMalformedAndAmbiguousFiles(t *testing.T) {
	text := `{"encoding":"utf8","data":"k"}`
	value := `{"encoding":"utf8","data":"v"}`
	validEntry := binaryExportStringEntry(text, value)
	pair := `{"field":` + text + `,"value":` + value + `}`
	cases := []struct{ name, data string }{
		{"invalid base64", binaryExportEnvelope(binaryExportStringEntry(text, `{"encoding":"base64","data":"%%%"}`))},
		{"truncated base64", binaryExportEnvelope(binaryExportStringEntry(text, `{"encoding":"base64","data":"/w"}`))},
		{"unknown encoding", binaryExportEnvelope(binaryExportStringEntry(text, `{"encoding":"hex","data":"ff"}`))},
		{"missing byte encoding", binaryExportEnvelope(binaryExportStringEntry(text, `{"data":"v"}`))},
		{"missing byte data", binaryExportEnvelope(binaryExportStringEntry(text, `{"encoding":"utf8"}`))},
		{"null byte data", binaryExportEnvelope(binaryExportStringEntry(text, `{"encoding":"utf8","data":null}`))},
		{"null string payload", binaryExportEnvelope(binaryExportStringEntry(text, `null`))},
		{"unknown byte property", binaryExportEnvelope(binaryExportStringEntry(text, `{"encoding":"utf8","data":"v","extra":true}`))},
		{"wrong format", strings.Replace(binaryExportEnvelope(validEntry), `"literedis"`, `"other"`, 1)},
		{"unknown version", strings.Replace(binaryExportEnvelope(validEntry), `"version":2`, `"version":3`, 1)},
		{"missing version", `{"format":"literedis","keys":[` + validEntry + `]}`},
		{"duplicate envelope property", `{"format":"literedis","version":2,"version":2,"keys":[` + validEntry + `]}`},
		{"duplicate entry property", binaryExportEnvelope(strings.Replace(validEntry, `"ttl":-1`, `"ttl":-1,"ttl":-1`, 1))},
		{"duplicate byte property", binaryExportEnvelope(binaryExportStringEntry(text, `{"encoding":"utf8","data":"a","data":"b"}`))},
		{"escaped duplicate property", binaryExportEnvelope(binaryExportStringEntry(text, `{"encoding":"utf8","data":"a","\u0064ata":"b"}`))},
		{"duplicate decoded key", binaryExportEnvelope(validEntry + "," + binaryExportStringEntry(`{"encoding":"base64","data":"aw=="}`, value))},
		{"duplicate empty key", binaryExportEnvelope(binaryExportStringEntry(`{"encoding":"utf8","data":""}`, value) + "," + binaryExportStringEntry(`{"encoding":"base64","data":""}`, value))},
		{"duplicate decoded hash field", binaryExportEnvelope(`{"key":` + text + `,"type":"hash","ttl":-1,"hash":[` + pair + `,{"field":{"encoding":"base64","data":"aw=="},"value":` + value + `}]}`)},
		{"duplicate decoded stream field", binaryExportEnvelope(`{"key":` + text + `,"type":"stream","ttl":-1,"stream":[{"id":"1-0","fields":[` + pair + `,{"field":{"encoding":"base64","data":"aw=="},"value":` + value + `}]}]}`)},
		{"duplicate pair property", binaryExportEnvelope(`{"key":` + text + `,"type":"hash","ttl":-1,"hash":[{"field":` + text + `,"field":` + text + `,"value":` + value + `}]}`)},
		{"lone high surrogate", binaryExportEnvelope(binaryExportStringEntry(text, `{"encoding":"utf8","data":"\ud800"}`))},
		{"lone low surrogate", binaryExportEnvelope(binaryExportStringEntry(text, `{"encoding":"utf8","data":"\udfff"}`))},
		{"surrogate followed by text", binaryExportEnvelope(binaryExportStringEntry(text, `{"encoding":"utf8","data":"\ud800x"}`))},
		{"invalid UTF8", binaryExportEnvelope(binaryExportStringEntry(text, "{\"encoding\":\"utf8\",\"data\":\"\xff\"}"))},
		{"unescaped NUL", binaryExportEnvelope(binaryExportStringEntry(text, "{\"encoding\":\"utf8\",\"data\":\"\x00\"}"))},
		{"wrong key type", binaryExportEnvelope(binaryExportStringEntry(`"plain"`, value))},
		{"wrong byte data type", binaryExportEnvelope(binaryExportStringEntry(text, `{"encoding":"utf8","data":23}`))},
		{"wrong string type", binaryExportEnvelope(binaryExportStringEntry(text, `42`))},
		{"wrong ttl type", binaryExportEnvelope(strings.Replace(validEntry, `"ttl":-1`, `"ttl":"-1"`, 1))},
		{"fractional ttl", binaryExportEnvelope(strings.Replace(validEntry, `"ttl":-1`, `"ttl":1.5`, 1))},
		{"invalid ttl", binaryExportEnvelope(strings.Replace(validEntry, `"ttl":-1`, `"ttl":-3`, 1))},
		{"nonexistent ttl", binaryExportEnvelope(strings.Replace(validEntry, `"ttl":-1`, `"ttl":-2`, 1))},
		{"missing ttl", binaryExportEnvelope(strings.Replace(validEntry, `,"ttl":-1`, ``, 1))},
		{"null ttl", binaryExportEnvelope(strings.Replace(validEntry, `"ttl":-1`, `"ttl":null`, 1))},
		{"case alias property", binaryExportEnvelope(strings.Replace(validEntry, `"type":"string"`, `"type":"string","Type":"hash"`, 1))},
		{"mixed payload types", binaryExportEnvelope(strings.TrimSuffix(validEntry, "}") + `,"list":[` + value + `]}`)},
		{"duplicate decoded set member", binaryExportEnvelope(`{"key":` + text + `,"type":"set","ttl":-1,"set":[` + value + `,{"encoding":"base64","data":"dg=="}]}`)},
		{"duplicate decoded zset member", binaryExportEnvelope(`{"key":` + text + `,"type":"zset","ttl":-1,"zset":[{"member":` + value + `,"score":1},{"member":{"encoding":"base64","data":"dg=="},"score":2}]}`)},
		{"unknown key type", binaryExportEnvelope(strings.Replace(validEntry, `"type":"string"`, `"type":"module"`, 1))},
		{"hash object instead of pairs", binaryExportEnvelope(`{"key":` + text + `,"type":"hash","ttl":-1,"hash":{"f":"v"}}`)},
		{"wrong list item type", binaryExportEnvelope(`{"key":` + text + `,"type":"list","ttl":-1,"list":["v"]}`)},
		{"wrong zset score type", binaryExportEnvelope(`{"key":` + text + `,"type":"zset","ttl":-1,"zset":[{"member":` + value + `,"score":"1"}]}`)},
		{"overflow zset score", binaryExportEnvelope(`{"key":` + text + `,"type":"zset","ttl":-1,"zset":[{"member":` + value + `,"score":1e999}]}`)},
		{"invalid stream ID", binaryExportEnvelope(`{"key":` + text + `,"type":"stream","ttl":-1,"stream":[{"id":"not-id","fields":[` + pair + `]}]}`)},
		{"out of order stream", binaryExportEnvelope(`{"key":` + text + `,"type":"stream","ttl":-1,"stream":[{"id":"2-0","fields":[` + pair + `]},{"id":"1-0","fields":[` + pair + `]}]}`)},
		{"trailing document", binaryExportEnvelope(validEntry) + ` []`},
		{"truncated document", strings.TrimSuffix(binaryExportEnvelope(validEntry), "}")},
		{"legacy duplicate property", `[{"key":"k","type":"string","ttl":-1,"string":"a","string":"b"}]`},
		{"legacy duplicate key", `[{"key":"k","type":"string","ttl":-1,"string":"a"},{"key":"\u006b","type":"string","ttl":-1,"string":"b"}]`},
		{"legacy duplicate hash field", `[{"key":"h","type":"hash","ttl":-1,"hash":{"f":"a","\u0066":"b"}}]`},
		{"legacy duplicate stream field", `[{"key":"x","type":"stream","ttl":-1,"stream":[{"id":"1-0","fields":{"f":"a","f":"b"}}]}]`},
		{"legacy lone surrogate key", `[{"key":"\ud800","type":"string","ttl":-1,"string":"a"}]`},
		{"legacy lone surrogate value", `[{"key":"k","type":"string","ttl":-1,"string":"\udfff"}]`},
		{"legacy invalid UTF8 field", "[{\"key\":\"h\",\"type\":\"hash\",\"ttl\":-1,\"hash\":{\"\xff\":\"v\"}}]"},
		{"legacy wrong value type", `[{"key":"k","type":"string","ttl":-1,"string":3}]`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if entries, err := ParseExportJSON([]byte(tc.data)); err == nil || len(entries) != 0 {
				t.Fatalf("invalid/ambiguous file exposed importable entries: entries=%#v err=%v", entries, err)
			}
		})
	}
}

func TestBinaryExportJSONValidatesWholeFileBeforeWrites(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)
	if err := client.Set(ctx, "existing", "original", 0).Err(); err != nil {
		t.Fatal(err)
	}
	commands := 0
	client.AddHook(exportCommandHook{before: func(cmd goredis.Cmder) error {
		commands++
		return nil
	}, beforePipeline: func(cmds []goredis.Cmder) error {
		commands += len(cmds)
		return nil
	}})
	first := binaryExportStringEntry(`{"encoding":"utf8","data":"existing"}`, `{"encoding":"utf8","data":"replacement"}`)
	bad := binaryExportStringEntry(`{"encoding":"utf8","data":"later"}`, `{"encoding":"base64","data":"!"}`)
	entries, err := ParseExportJSON([]byte(binaryExportEnvelope(first + "," + bad)))
	if err == nil || len(entries) != 0 {
		t.Fatalf("late validation failed to reject whole file: entries=%#v err=%v", entries, err)
	}
	if commands != 0 {
		t.Fatalf("parser touched Redis: %d commands", commands)
	}
	if got := client.Get(ctx, "existing").Val(); got != "original" {
		t.Fatalf("target mutated before file validation: %q", got)
	}
}

func TestBinaryExportJSONRejectsImportBudgets(t *testing.T) {
	text := `{"encoding":"utf8","data":"k"}`
	cases := []struct {
		name string
		make func() []byte
	}{
		{"decoded key byte budget", func() []byte {
			value := base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{0xff}, ImportMaxKeyBytes))
			return []byte(binaryExportEnvelope(binaryExportStringEntry(text, `{"encoding":"base64","data":"`+value+`"}`)))
		}},
		{"key item budget", func() []byte {
			items := strings.TrimSuffix(strings.Repeat(`{"encoding":"utf8","data":""},`, ImportMaxKeyItems+1), ",")
			return []byte(binaryExportEnvelope(`{"key":` + text + `,"type":"list","ttl":-1,"list":[` + items + `]}`))
		}},
		{"legacy decoded byte budget", func() []byte {
			data, err := json.Marshal([]config.ExportedKey{{Key: "k", Type: "string", TTL: -1, String: strings.Repeat("v", ImportMaxKeyBytes)}})
			if err != nil {
				t.Fatal(err)
			}
			return data
		}},
		{"file key count budget", func() []byte {
			entries := make([]string, ExportMaxKeys+1)
			for i := range entries {
				entries[i] = binaryExportStringEntry(`{"encoding":"utf8","data":"`+strconv.Itoa(i)+`"}`, `{"encoding":"utf8","data":""}`)
			}
			return []byte(binaryExportEnvelope(strings.Join(entries, ",")))
		}},
		{"encoded file byte budget", func() []byte {
			// Trailing whitespace is valid JSON but still counts toward file size.
			data := []byte(binaryExportEnvelope(binaryExportStringEntry(text, `{"encoding":"utf8","data":""}`)))
			return append(data, bytes.Repeat([]byte{' '}, ExportMaxFileBytes-len(data)+1)...)
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if entries, err := ParseExportJSON(tc.make()); err == nil || len(entries) != 0 {
				t.Fatalf("over-budget file accepted: entries=%d err=%v", len(entries), err)
			}
		})
	}
}

func TestBinaryExportQuoteRedisArgAllBytes(t *testing.T) {
	all := make([]byte, 256)
	for i := range all {
		all[i] = byte(i)
	}
	for _, input := range []string{"", string(all), "中文🙂\x00\"\\\r\n"} {
		quoted := quoteRedisArg(input)
		if len(quoted) < 2 || quoted[0] != '"' || quoted[len(quoted)-1] != '"' {
			t.Fatalf("argument not quoted: %q", quoted)
		}
		for _, b := range []byte(quoted) {
			if b < 0x20 || b >= 0x7f {
				t.Fatalf("literal control/non-ASCII byte %#x in %q", b, quoted)
			}
		}
		decoded := decodeBinaryRedisCLIArg(t, quoted)
		if decoded != input {
			t.Fatalf("redis-cli escape lost bytes: got %q, want %q", decoded, input)
		}
	}
	for i := 0; i < 256; i++ {
		quoted := quoteRedisArg(string([]byte{byte(i)}))
		if i < 0x20 || i >= 0x7f {
			want := fmt.Sprintf(`"\x%02x"`, i)
			if named, ok := map[int]string{'\n': `"\n"`, '\r': `"\r"`, '\t': `"\t"`}[i]; ok && quoted == named {
				continue // Preserve the existing redis-cli-compatible named escapes.
			}
			if !strings.EqualFold(quoted, want) {
				t.Errorf("byte %#x should use redis-cli \\xHH: got %q, want %q", i, quoted, want)
			}
		}
	}
}

// Redis CLI's sdssplitargs accepts hex escapes (not Go's \\u or \\U).
func decodeBinaryRedisCLIArg(t *testing.T, quoted string) string {
	t.Helper()
	var out []byte
	for i := 1; i < len(quoted)-1; i++ {
		b := quoted[i]
		if b != '\\' {
			out = append(out, b)
			continue
		}
		i++
		if i >= len(quoted)-1 {
			t.Fatalf("trailing escape in %q", quoted)
		}
		switch quoted[i] {
		case '\\', '"':
			out = append(out, quoted[i])
		case 'n':
			out = append(out, '\n')
		case 'r':
			out = append(out, '\r')
		case 't':
			out = append(out, '\t')
		case 'a':
			out = append(out, '\a')
		case 'b':
			out = append(out, '\b')
		case 'x':
			if i+2 >= len(quoted)-1 {
				t.Fatalf("truncated hex escape: %q", quoted)
			}
			n, err := strconv.ParseUint(quoted[i+1:i+3], 16, 8)
			if err != nil {
				t.Fatal(err)
			}
			out = append(out, byte(n))
			i += 2
		default:
			t.Fatalf("unsupported redis-cli escape \\%c in %q", quoted[i], quoted)
		}
	}
	return string(out)
}
