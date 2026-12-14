# Lossless JSON export / 无损 JSON 导出

New exports use the following file envelope. The format and version are required; unknown versions fail before any Redis writes. 新导出包含格式标识和版本，未知版本不会开始写入。

```json
{
  "format": "literedis",
  "version": 2,
  "keys": [
    {
      "key": {"encoding": "utf8", "data": "example"},
      "type": "hash",
      "ttl": -1,
      "hash": [
        {
          "field": {"encoding": "base64", "data": "/wA="},
          "value": {"encoding": "utf8", "data": "你好"}
        }
      ]
    }
  ]
}
```

## Byte fields / 字节字段

Every Redis byte string uses an explicit `{encoding,data}` object:

- `utf8`: exact valid Unicode text; JSON escaping preserves NUL and other controls.
- `base64`: canonical, padded standard Base64, without whitespace. It preserves arbitrary bytes, not encryption.

所有 Redis 字节串都明确标注编码。有效 UTF-8 保持可读（包括通过 JSON 转义保留的 NUL）；无效 UTF-8 使用标准 Base64。不会把 Base64 字面文本误判成编码数据。

| Entry type | Payload |
| --- | --- |
| All | `key` is a byte object; `type` is a supported type name; `ttl` is integer seconds (`-1` permanent, `0` immediately expired) |
| String | `string`: byte object, including empty string |
| Hash | `hash`: array of `{field: byte object, value: byte object}` |
| List | `list`: ordered array of byte objects |
| Set | `set`: array of distinct byte objects |
| ZSet | `zset`: array of `{member: byte object, score: finite number}` |
| Stream | `stream`: ordered array of `{id: ASCII Redis ID, fields: array of field/value objects}` |

Keys, fields, members and values may be empty byte strings. List duplicates remain ordered. Hash fields, Set/ZSet members and file keys must be unique after decoding. Stream IDs must be strictly increasing and valid; Stream field names must be unique within each message; source messages containing repeated field names are rejected rather than silently collapsed. Field/value bytes are preserved, but field ordering within a Stream message is not modeled or preserved. Stream export covers entries only, not consumer groups or pending state.

允许空键、空字段和空成员。List 保留重复项及顺序；解码后的 Hash 字段、Set/ZSet 成员及文件内 key 必须唯一；Stream 消息 ID 严格递增，每条消息字段唯一；源消息包含重复字段名时明确拒绝导出，不静默合并。保留字段和值的字节，但不保留消息内字段顺序。Stream 导出只包含消息，不包含消费者组或 pending 状态。

## Compatibility and validation / 兼容与校验

- Old arrays of plain `ExportedKey` objects remain importable, including an omitted empty String payload. Older LiteRedis versions cannot import v2 files. Bytes already replaced by an old exporter cannot be recovered.
- The entire file is checked before starting the import: strict field names and types, required fields, supported format/version, valid Unicode/surrogate pairs, canonical Base64, duplicate names/decoded keys/fields/members, TTL and size/item budgets. Unknown fields and `null` are rejected rather than ignored.
- Existing limits remain: 5000 keys, 64MiB encoded file; export up to 32MiB / 100000 items per key; import up to 5MiB / 10000 items per key (Stream at most 1000 fields per entry). Encoding adds overhead and counts toward the file limit. A pre-allocation token pass rejects oversized containers and files exceeding 2,000,000 JSON value nodes; split high-fan-out files even when under 64MiB. Strict shape decoding is performed one key at a time, not as a whole-file map tree.
- Validation is not a Redis transaction. Runtime errors or cancellation do not undo earlier writes; existing keys are skipped by default. Writes still use bounded staging and the existing unknown-outcome safeguards.
- Paged export is not a consistent snapshot. Pause source writes or use native Redis backup tools where consistency is required. Binary format support does not add binary-key navigation/editing to the frontend bridge.

旧格式继续兼容，但过去已损坏的字节无法恢复。整个文件先校验再写入，不代表导入是全文件事务；运行期错误或取消不回滚先前写入。现有上限、默认跳过已有 key、分阶段构建和未知结果保护保持不变。分页导出不是一致性快照。二进制文件格式支持不等于前端增加了二进制键导航和编辑能力。

## Command files / 命令文件

Command exports use redis-cli double-quoted byte escapes (`\\`, `\"`, `\n`, `\r`, `\t`, `\xHH`), emitting only ASCII command lines. They are interactive redis-cli command text, not shell scripts or RESP streams for `redis-cli --pipe`. The application's file import accepts JSON, not command text.

命令文件使用 redis-cli 双引号字节转义，避免原始控制字符或二进制字节损坏命令行；应用内导入仍只接受 JSON。
