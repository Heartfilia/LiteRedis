import { test } from 'node:test'
import assert from 'node:assert/strict'
import { memberJsonText, memberJsonDocument } from './memberJson.js'
import { locateRow, valueAnchor } from './valueLocation.js'
import { jsonTargetFor } from './jsonTree.js'
import { valueLocationLabel, valueSearchLabels } from '../i18n/valueSearch.js'

const raw = ' {"a":["🙂上海",{"city.name":"上海"}],"id":9223372036854775807}'
const offset = i => [...raw.slice(0, i)].length + 1
const first = offset(raw.indexOf('上海')), second = offset(raw.lastIndexOf('上海'))

test('only verified collection payloads offer JSON, with offsets relative to the complete cell', () => {
  for (const [type, kind, identity, value, items, indices, location] of [
    ['hash', 'value', 'address', raw, [['address', raw]], undefined, 'address'],
    ['list', 'index', '599', raw, [raw, raw], [2, 599], '599'],
    ['set', 'member', raw, '✓', [raw]],
    ['zset', 'member', raw, '42', [{ member: raw, score: 42 }], undefined, '42'],
    ['stream', 'stream_value', '2-0 / data / copy', raw, [{ id: '2-0', fields: { 'data / copy': raw } }], undefined, '2-0 / data / copy'],
  ]) {
    const anchor = valueAnchor(identity, value)
    const hit = { type, kind, location, anchor, offset: first, match: '上海', before: '…', after: '…' }
    const mark = locateRow(hit, items, indices)
    assert.equal(memberJsonText({ hit, mark }), raw)
    const hits = [{ ...hit, anchor: 'different' }, hit, { ...hit, offset: second }, { ...hit, kind: 'score' }, { ...hit, location: 'another' }]
    const doc = memberJsonDocument(raw, hits, anchor, kind, location)
    assert.deepEqual(doc.indices, [1, 2])
    assert.equal(jsonTargetFor(doc, first).jsonPath, '$.a[0]')
    assert.equal(jsonTargetFor(doc, second).jsonPath, '$.a[1]["city.name"]')
    assert.equal(doc.data.id.raw, '9223372036854775807')
    assert.equal(memberJsonText({ hit, mark: null }), null)
  }
})

test('Stream JSON requires a matching entry, full field and value even for identical shortened locations', () => {
  const id = '18446744073709551615-123'
  const prefix = 'key / ' + '🙂'.repeat(65)
  const a = prefix + 'A', b = prefix + 'B'
  const entries = [{ id: '3-0', fields: { [b]: raw } }, { id, fields: { [a]: raw, [b]: raw } }]
  const identity = `${id} / ${b}`
  const location = [...identity].slice(0, 64).join('') + '…'
  const hit = { type: 'stream', kind: 'stream_value', anchor: valueAnchor(identity, raw), location, match: '上海', offset: first }
  const mark = locateRow(hit, entries)
  assert.equal(mark.index, 1)
  assert.equal(mark.entryID, id)
  assert.equal(mark.field, b)
  assert.equal(memberJsonText({ hit, mark }), raw)
  assert.equal(valueLocationLabel(valueSearchLabels.en, hit, mark), `Message value · ${identity}`)
  const other = { ...hit, anchor: valueAnchor(`${id} / ${a}`, raw) }
  const hits = [other, hit, { ...hit, offset: second }, { ...hit, kind: 'stream_field', location: id }]
  assert.deepEqual(memberJsonDocument(raw, hits, hit.anchor, hit.kind, location).indices, [1, 2])
  assert.equal(locateRow({ ...hit, location: `${id} / wrong` }, entries), null)
  assert.equal(locateRow({ ...hit, location: id }, entries), null)
  assert.equal(locateRow(hit, [entries[0]]), null)
  assert.equal(locateRow(hit, [{ id, fields: { [b]: raw + ' ' } }]), null)
})

test('Stream empty field names retain their identity; a JSON-looking field name is never a payload', () => {
  const id = '1-0'
  const fields = { '': raw, [raw]: raw }
  const hit = { type: 'stream', kind: 'stream_value', location: '1-0 / ', anchor: valueAnchor('1-0 / ', raw), match: '上海', offset: first }
  const mark = locateRow(hit, [{ id, fields }])
  assert.equal(mark.field, '')
  assert.equal(memberJsonText({ hit, mark }), raw)
  assert.equal(valueLocationLabel(valueSearchLabels.zh, hit, mark), '消息字段值 · 1-0 / ""')
  const name = { ...hit, kind: 'stream_field', location: id, anchor: valueAnchor(`1-0 / ${raw}`, raw) }
  const nameMark = locateRow(name, [{ id, fields }])
  assert.equal(nameMark.field, raw)
  assert.equal(memberJsonText({ hit: name, mark: nameMark }), null)
})

test('List duplicate values, Hash fields and ZSet scores never share another row’s cursor', () => {
  const hit = { type: 'list', kind: 'index', location: '2', offset: first, match: '上海', anchor: valueAnchor('2', raw) }
  assert.equal(locateRow(hit, [raw], [0]), null)
  assert.equal(locateRow(hit, [raw], [-1]), null)
  assert.equal(locateRow(hit, [raw + ' '], [2]), null)
  assert.equal(memberJsonDocument(raw, [hit], hit.anchor, hit.kind, '0'), null)
  const mark = locateRow(hit, [raw], [2])
  for (const [type, kind] of [['hash', 'field'], ['zset', 'score'], ['stream', 'stream_value'], ['string', 'text']]) {
    assert.equal(memberJsonText({ hit: { ...hit, type, kind }, mark: { ...mark, kind } }), null)
  }
})

test('member JSON respects document limits and partial escapes remain text-only matches', () => {
  const hit = { type: 'set', kind: 'member', match: '4e0a', offset: 5, anchor: 'abc' }
  const parse = text => memberJsonDocument(text, [hit], hit.anchor, hit.kind)
  const text = String.raw`["\u4e0a"]`
  assert.equal(jsonTargetFor(parse(text), hit.offset), null)
  assert.equal(parse('{"x":1,"x":2}'), null)
  assert.equal(parse('{invalid'), null)
  assert.equal(parse('['.repeat(258) + '0' + ']'.repeat(258)), null)
  assert.equal(parse('[' + ' '.repeat(131072) + ']'), null)
  assert.equal(memberJsonDocument(text, Array(21).fill(hit), hit.anchor, hit.kind), null)
  for (const head of ['plain', '"', '123', '['.repeat(131072)]) {
    assert.equal(memberJsonText({ hit, mark: { head, match: '4e0a', tail: '', kind: 'member' } }), null)
  }
})
