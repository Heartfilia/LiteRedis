package redis

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"reflect"
	"sort"
	"strconv"
	"unicode/utf8"

	"LiteRedis/backend/config"
)

const exportJSONHeader = "{\"format\":\"literedis\",\"version\":2,\"keys\":[\n"
const exportJSONFooter = "\n]}\n"
const exportJSONMaxNodes = 2_000_000

// Match validateExportJSONValue: one node per value/container, not per
// property name. Count the v2 wire shape without marshalling/reading it twice.
func exportJSONKeyNodes(e config.ExportedKey) int {
	// Key object, encoded key (object and two strings), type, TTL.
	n := 6
	if e.Type == "string" {
		return n + 3
	}
	n++ // payload array
	n += 7*len(e.Hash) + 3*(len(e.List)+len(e.Set)) + 5*len(e.ZSet)
	for _, msg := range e.Stream {
		n += 3 + 7*len(msg.Fields)
	}
	return n
}

// The output is still a private temporary file while this check runs. Only
// retained entries consume the file-wide import budget.
type exportRestoreCheck struct {
	choose    func(string) (bool, error)
	seen      map[string]bool
	remaining int
}

func newExportRestoreCheck(choose func(string) (bool, error)) exportRestoreCheck {
	if choose == nil {
		return exportRestoreCheck{}
	}
	return exportRestoreCheck{choose, make(map[string]bool), exportJSONMaxNodes - 4} // envelope, format, version, keys
}

func (c *exportRestoreCheck) skip(entry config.ExportedKey) (bool, error) {
	if c.seen == nil {
		return false, nil
	}
	nodes := exportJSONKeyNodes(entry)
	if !c.seen[entry.Key] && nodes <= c.remaining && validateExportedKey(entry) == nil && uniqueExportMembers(entry) {
		c.seen[entry.Key] = true
		c.remaining -= nodes
		return false, nil
	}
	if c.choose == nil {
		return true, nil
	}
	filter, err := c.choose(entry.Key)
	c.choose = nil
	if !filter {
		c.seen = nil
	}
	return filter, err
}

// Wire-only types: never send arbitrary Redis bytes through JSON strings/map keys.
// Keeping this separate from ExportedKey also preserves the raw-byte copy path.
type exportBytes struct {
	Encoding string `json:"encoding"`
	Data     string `json:"data"`
}

func encodeExportBytes(s string) exportBytes {
	if utf8.ValidString(s) {
		return exportBytes{"utf8", s}
	}
	return exportBytes{"base64", base64.StdEncoding.EncodeToString([]byte(s))}
}
func (b exportBytes) decode() (string, error) {
	switch b.Encoding {
	case "utf8":
		return b.Data, nil
	case "base64":
		data, err := base64.StdEncoding.Strict().DecodeString(b.Data)
		// Reject whitespace/noncanonical encodings as well as malformed padding.
		if err != nil || base64.StdEncoding.EncodeToString(data) != b.Data {
			return "", errors.New("无效的 Base64 字节编码")
		}
		return string(data), nil
	default:
		return "", fmt.Errorf("不支持的字节编码: %q", b.Encoding)
	}
}

// Required members must be present, even for an empty Redis byte string.
func (b *exportBytes) UnmarshalJSON(data []byte) error {
	var wire struct {
		Encoding *string `json:"encoding"`
		Data     *string `json:"data"`
	}
	if err := decodeExportStrict(data, &wire); err != nil {
		return err
	}
	if wire.Encoding == nil || wire.Data == nil {
		return errors.New("字节字段缺少 encoding 或 data")
	}
	b.Encoding, b.Data = *wire.Encoding, *wire.Data
	_, err := b.decode()
	return err
}

type exportField struct {
	Field exportBytes `json:"field"`
	Value exportBytes `json:"value"`
}
type exportZMember struct {
	Member exportBytes `json:"member"`
	Score  *float64    `json:"score"`
}
type exportStream struct {
	ID     string        `json:"id"`
	Fields []exportField `json:"fields"`
}
type exportJSONKey struct {
	Key    *exportBytes    `json:"key"`
	Type   string          `json:"type"`
	TTL    *int64          `json:"ttl"`
	String *exportBytes    `json:"string,omitempty"`
	Hash   []exportField   `json:"hash,omitempty"`
	List   []exportBytes   `json:"list,omitempty"`
	Set    []exportBytes   `json:"set,omitempty"`
	ZSet   []exportZMember `json:"zset,omitempty"`
	Stream []exportStream  `json:"stream,omitempty"`
}

func encodeExportFields(fields map[string]string) []exportField {
	names := make([]string, 0, len(fields))
	for name := range fields {
		names = append(names, name)
	}
	sort.Strings(names)
	out := make([]exportField, 0, len(names))
	for _, name := range names {
		out = append(out, exportField{encodeExportBytes(name), encodeExportBytes(fields[name])})
	}
	return out
}
func encodeExportJSONKey(e config.ExportedKey) exportJSONKey {
	key, ttl := encodeExportBytes(e.Key), e.TTL
	out := exportJSONKey{Key: &key, Type: e.Type, TTL: &ttl}
	switch e.Type {
	case "string":
		value := encodeExportBytes(e.String)
		out.String = &value
	case "hash":
		out.Hash = encodeExportFields(e.Hash)
	case "list":
		for _, s := range e.List {
			out.List = append(out.List, encodeExportBytes(s))
		}
	case "set":
		for _, s := range e.Set {
			out.Set = append(out.Set, encodeExportBytes(s))
		}
	case "zset":
		for _, z := range e.ZSet {
			score := z.Score
			out.ZSet = append(out.ZSet, exportZMember{encodeExportBytes(z.Member), &score})
		}
	case "stream":
		for _, s := range e.Stream {
			out.Stream = append(out.Stream, exportStream{s.ID, encodeExportFields(s.Fields)})
		}
	}
	return out
}
func decodeExportFields(fields []exportField) (map[string]string, error) {
	out := make(map[string]string, len(fields))
	for _, pair := range fields {
		field, err := pair.Field.decode()
		if err != nil {
			return nil, err
		}
		value, err := pair.Value.decode()
		if err != nil {
			return nil, err
		}
		if _, exists := out[field]; exists {
			return nil, errors.New("重复的解码后字段名")
		}
		out[field] = value
	}
	return out, nil
}
func (w exportJSONKey) decode() (config.ExportedKey, error) {
	if w.Key == nil || w.TTL == nil {
		return config.ExportedKey{}, errors.New("key 或 ttl 缺失")
	}
	key, err := w.Key.decode()
	if err != nil {
		return config.ExportedKey{}, err
	}
	e := config.ExportedKey{Key: key, Type: w.Type, TTL: *w.TTL}
	// Reject mixed payloads rather than silently discarding unrelated fields.
	if (w.Type != "string" && w.String != nil) || (w.Type != "hash" && w.Hash != nil) || (w.Type != "list" && w.List != nil) || (w.Type != "set" && w.Set != nil) || (w.Type != "zset" && w.ZSet != nil) || (w.Type != "stream" && w.Stream != nil) {
		return e, errors.New("数据类型与内容不匹配")
	}
	switch w.Type {
	case "string":
		if w.String == nil {
			return e, errors.New("string 内容缺失")
		}
		e.String, err = w.String.decode()
	case "hash":
		e.Hash, err = decodeExportFields(w.Hash)
	case "list", "set":
		values := w.List
		if w.Type == "set" {
			values = w.Set
		}
		decoded := make([]string, 0, len(values))
		for _, b := range values {
			s, decodeErr := b.decode()
			if decodeErr != nil {
				return e, decodeErr
			}
			decoded = append(decoded, s)
		}
		if w.Type == "set" {
			e.Set = decoded
		} else {
			e.List = decoded
		}
	case "zset":
		for _, z := range w.ZSet {
			if z.Score == nil {
				return e, errors.New("zset score 缺失")
			}
			member, decodeErr := z.Member.decode()
			if decodeErr != nil {
				return e, decodeErr
			}
			e.ZSet = append(e.ZSet, config.ZSetMember{Member: member, Score: *z.Score})
		}
	case "stream":
		for _, s := range w.Stream {
			fields, decodeErr := decodeExportFields(s.Fields)
			if decodeErr != nil {
				return e, decodeErr
			}
			e.Stream = append(e.Stream, config.StreamEntry{ID: s.ID, Fields: fields})
		}
	default:
		return e, fmt.Errorf("不支持写入的类型: %s", w.Type)
	}
	return e, err
}
func decodeExportStrict(data []byte, out any) error {
	// encoding/json matches names case-insensitively and accepts null for scalar
	// values. Neither behavior is safe for a file that will mutate Redis.
	var raw any
	probe := json.NewDecoder(bytes.NewReader(data))
	probe.UseNumber()
	if err := probe.Decode(&raw); err != nil {
		return err
	}
	if err := validateExportJSONShape(raw, reflect.TypeOf(out).Elem()); err != nil {
		return err
	}
	d := json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	if err := d.Decode(out); err != nil {
		return err
	}
	if err := d.Decode(new(any)); err != io.EOF {
		return errors.New("JSON 包含多余内容")
	}
	return nil
}

func validateExportJSONShape(value any, typ reflect.Type) error {
	for typ.Kind() == reflect.Pointer {
		typ = typ.Elem()
	}
	if value == nil {
		return errors.New("导出字段不能为 null")
	}
	switch typ.Kind() {
	case reflect.Struct:
		object, ok := value.(map[string]any)
		if !ok {
			return errors.New("导出字段必须为对象")
		}
		fields := make(map[string]reflect.Type, typ.NumField())
		for i := 0; i < typ.NumField(); i++ {
			field := typ.Field(i)
			name := field.Tag.Get("json")
			comma := bytes.IndexByte([]byte(name), ',')
			optional := comma >= 0
			if optional {
				name = name[:comma]
			}
			fields[name] = field.Type
			if _, present := object[name]; !present && !optional {
				return fmt.Errorf("缺少导出字段: %s", name)
			}
		}
		for name, child := range object {
			field, ok := fields[name]
			if !ok {
				return fmt.Errorf("未知的导出字段: %q", name)
			}
			if err := validateExportJSONShape(child, field); err != nil {
				return fmt.Errorf("字段 %s: %w", name, err)
			}
		}
	case reflect.Slice:
		array, ok := value.([]any)
		if !ok {
			return errors.New("导出字段必须为数组")
		}
		for _, child := range array {
			if err := validateExportJSONShape(child, typ.Elem()); err != nil {
				return err
			}
		}
	case reflect.Map:
		object, ok := value.(map[string]any)
		if !ok {
			return errors.New("导出字段必须为对象")
		}
		for _, child := range object {
			if err := validateExportJSONShape(child, typ.Elem()); err != nil {
				return err
			}
		}
	case reflect.String:
		if _, ok := value.(string); !ok {
			return errors.New("导出字段必须为字符串")
		}
	case reflect.Int, reflect.Int64, reflect.Float64:
		if _, ok := value.(json.Number); !ok {
			return errors.New("导出字段必须为数字")
		}
	}
	return nil
}

// ParseExportJSON validates the ENTIRE file before a caller can start writing.
// Legacy arrays are accepted, but invalid Unicode/duplicate JSON names are not:
// encoding/json would otherwise silently replace bytes or keep the last field.
func ParseExportJSON(data []byte) ([]config.ExportedKey, error) {
	if len(data) > ExportMaxFileBytes {
		return nil, errors.New("文件超过 64MiB")
	}
	data = bytes.TrimSpace(data)
	if len(data) == 0 {
		return nil, errors.New("空的导出文件")
	}
	if err := validateExportJSONText(data); err != nil {
		return nil, err
	}
	var rawEntries []json.RawMessage
	var entries []config.ExportedKey
	if data[0] == '[' {
		// Require identity/type/TTL explicitly, while retaining legacy empty String
		// payloads (older exporters omitted the empty string via omitempty).
		if err := json.Unmarshal(data, &rawEntries); err != nil {
			return nil, err
		}
		entries = make([]config.ExportedKey, 0, len(rawEntries))
		for _, raw := range rawEntries {
			var fields map[string]json.RawMessage
			if err := json.Unmarshal(raw, &fields); err != nil {
				return nil, err
			}
			var kind string
			if err := json.Unmarshal(fields["type"], &kind); err != nil {
				return nil, err
			}
			for _, name := range []string{"string", "hash", "list", "set", "zset", "stream"} {
				if _, ok := fields[name]; ok && kind != name {
					return nil, errors.New("旧格式数据类型与内容不匹配")
				}
			}
			var entry config.ExportedKey
			if err := decodeExportStrict(raw, &entry); err != nil {
				return nil, err
			}
			if err := validateExportedKey(entry); err != nil {
				return nil, err
			}
			entries = append(entries, entry)
		}
	} else {
		var envelope map[string]json.RawMessage
		if err := json.Unmarshal(data, &envelope); err != nil {
			return nil, err
		}
		if len(envelope) != 3 || envelope["format"] == nil || envelope["version"] == nil || envelope["keys"] == nil {
			return nil, errors.New("无效的导出文件头")
		}
		for _, raw := range envelope {
			if bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
				return nil, errors.New("导出文件头不能为 null")
			}
		}
		var doc struct {
			Format  string            `json:"format"`
			Version int               `json:"version"`
			Keys    []json.RawMessage `json:"keys"`
		}
		// Decode only the envelope and raw entries; strict entry shapes follow.
		d := json.NewDecoder(bytes.NewReader(data))
		d.DisallowUnknownFields()
		if err := d.Decode(&doc); err != nil {
			return nil, err
		}
		if doc.Format != "literedis" || doc.Version != 2 {
			return nil, errors.New("不支持的导出格式或版本（需要 literedis version 2）")
		}
		if len(doc.Keys) > ExportMaxKeys {
			return nil, fmt.Errorf("单次最多导入 %d 个 key", ExportMaxKeys)
		}
		entries = make([]config.ExportedKey, 0, len(doc.Keys))
		for i, raw := range doc.Keys {
			var wire exportJSONKey
			if err := decodeExportStrict(raw, &wire); err != nil {
				return nil, fmt.Errorf("第 %d 个 key: %w", i+1, err)
			}
			entry, err := wire.decode()
			if err != nil {
				return nil, fmt.Errorf("第 %d 个 key: %w", i+1, err)
			}
			if err := validateExportedKey(entry); err != nil {
				return nil, fmt.Errorf("第 %d 个 key: %w", i+1, err)
			}
			entries = append(entries, entry)
		}
	}
	if len(entries) == 0 || len(entries) > ExportMaxKeys {
		return nil, fmt.Errorf("导入 key 数必须为 1 到 %d", ExportMaxKeys)
	}
	seen := make(map[string]bool, len(entries))
	for i, entry := range entries {
		if seen[entry.Key] {
			return nil, fmt.Errorf("第 %d 个 key 与先前条目重复", i+1)
		}
		seen[entry.Key] = true
		if entry.TTL == -2 {
			return nil, fmt.Errorf("第 %d 个 key 的 TTL 为不存在状态", i+1)
		}
		if err := validateExportedKey(entry); err != nil {
			return nil, fmt.Errorf("第 %d 个 key: %w", i+1, err)
		}
		if !uniqueExportMembers(entry) {
			return nil, fmt.Errorf("第 %d 个 key 包含重复成员", i+1)
		}
	}
	return entries, nil
}

func uniqueExportMembers(entry config.ExportedKey) bool {
	unique := make(map[string]bool, len(entry.Set)+len(entry.ZSet))
	for _, member := range entry.Set {
		if unique[member] {
			return false
		}
		unique[member] = true
	}
	for _, z := range entry.ZSet {
		if unique[z.Member] {
			return false
		}
		unique[z.Member] = true
	}
	return true
}

func validateExportJSONText(data []byte) error {
	if !utf8.Valid(data) {
		return errors.New("JSON 不是有效 UTF-8；二进制内容请使用 Base64")
	}
	// Validate surrogate pairs before encoding/json normalizes lone surrogates.
	for i := 0; i < len(data); i++ {
		if data[i] != '"' {
			continue
		}
		for i++; i < len(data) && data[i] != '"'; i++ {
			if data[i] != '\\' {
				continue
			}
			i++
			if i >= len(data) || data[i] != 'u' {
				continue
			}
			if i+4 >= len(data) {
				return errors.New("不完整的 Unicode 转义")
			}
			n, err := strconv.ParseUint(string(data[i+1:i+5]), 16, 16)
			if err != nil {
				return err
			}
			i += 4
			if n >= 0xDC00 && n <= 0xDFFF {
				return errors.New("孤立的 Unicode 低代理项")
			}
			if n >= 0xD800 && n <= 0xDBFF {
				if i+6 >= len(data) || data[i+1] != '\\' || data[i+2] != 'u' {
					return errors.New("孤立的 Unicode 高代理项")
				}
				low, err := strconv.ParseUint(string(data[i+3:i+7]), 16, 16)
				if err != nil || low < 0xDC00 || low > 0xDFFF {
					return errors.New("无效的 Unicode 代理项对")
				}
				i += 6
			}
		}
	}
	d := json.NewDecoder(bytes.NewReader(data))
	d.UseNumber()
	remainingNodes := exportJSONMaxNodes // conservative parser container budget, independent of encoded bytes
	if err := validateExportJSONValue(d, 0, &remainingNodes); err != nil {
		return err
	}
	if _, err := d.Token(); err != io.EOF {
		return errors.New("JSON 包含多余内容")
	}
	return nil
}
func validateExportJSONValue(d *json.Decoder, depth int, remaining *int) error {
	*remaining--
	if *remaining < 0 {
		return errors.New("JSON 解析节点过多，请拆分文件")
	}
	if depth > 32 {
		return errors.New("JSON 嵌套过深")
	}
	token, err := d.Token()
	if err != nil {
		return err
	}
	delim, ok := token.(json.Delim)
	if !ok {
		return nil
	}
	switch delim {
	case '{':
		names := map[string]bool{}
		for d.More() {
			if len(names) >= ImportMaxKeyItems {
				return errors.New("JSON 对象字段超过单 key 项数上限")
			}
			name, err := d.Token()
			if err != nil {
				return err
			}
			s, ok := name.(string)
			if !ok {
				return errors.New("无效的 JSON 属性名")
			}
			if names[s] {
				return errors.New("重复的 JSON 属性名")
			}
			names[s] = true
			if err := validateExportJSONValue(d, depth+1, remaining); err != nil {
				return err
			}
		}
	case '[':
		// Bound fan-out during the token pass, before building a full DOM or
		// typed slice. Exact decoded-byte/type-specific budgets follow later.
		limit := ImportMaxKeyItems
		if depth <= 1 {
			limit = ExportMaxKeys
		}
		count := 0
		for d.More() {
			count++
			if count > limit {
				return errors.New("JSON 数组超过 key 或单 key 项数上限")
			}
			if err := validateExportJSONValue(d, depth+1, remaining); err != nil {
				return err
			}
		}
	default:
		return errors.New("无效的 JSON 分隔符")
	}
	_, err = d.Token()
	return err
}

// FormatExportJSON uses the same versioned wire format as streamed file export.
func FormatExportJSON(entries []config.ExportedKey) ([]byte, error) {
	var out bytes.Buffer
	out.WriteString(exportJSONHeader)
	encoder := json.NewEncoder(&out)
	written := 0
	for _, entry := range entries {
		if entry.TTL == 0 || entry.TTL == -2 {
			continue
		}
		if written > 0 {
			out.WriteString(",\n")
		}
		if err := encoder.Encode(encodeExportJSONKey(entry)); err != nil {
			return nil, err
		}
		written++
	}
	if written == 0 {
		return nil, errors.New("没有可导出的 Key")
	}
	out.WriteString(exportJSONFooter)
	return out.Bytes(), nil
}
