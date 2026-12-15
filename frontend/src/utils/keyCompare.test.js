import test from 'node:test'
import assert from 'node:assert/strict'
import { compareSnapshots, previewRow } from './keyCompare.js'

const snapshot = (rows, type = 'hash') => ({ state: 'ok', type, rows })
const string = text => snapshot([['$', text]], 'string')

test('incomplete and incompatible snapshots cannot produce a content verdict', () => {
  for (const state of ['missing', 'incomplete', 'binary', 'unsupported', 'limit']) {
    assert.equal(compareSnapshots({ state, type: 'hash' }, snapshot([])), null)
  }
  assert.equal(compareSnapshots(string(''), snapshot([])), null)
})

test('row identities, not ordering or truthiness, determine membership', () => {
  const a = snapshot([['a', '1'], ['', ''], ['__proto__', 'foo'], ['old', '']])
  const b = snapshot([['__proto__', 'foo'], ['a', '2'], ['', ''], ['new', '']])
  const { counts, rows } = compareSnapshots(a, b)
  assert.deepEqual(counts, { same: 2, changed: 1, removed: 1, added: 1 })
  assert.equal(previewRow(rows[3]).right, null)
  assert.equal(previewRow(rows[3]).left, '""')
})

test('list positions, members, scores and stream IDs remain distinct', () => {
  for (const [kind, a, b, changed, removed] of [
    ['list', [['0', 'A'], ['1', 'B'], ['2', 'A']], [['0', 'A'], ['1', 'B']], 0, 1],
    ['set', [['a', '✓'], ['b', '✓']], [['b', '✓'], ['a', '✓']], 0, 0],
    ['zset', [['a', '1'], ['b', '2']], [['b', '2'], ['a', '3']], 1, 0],
    ['stream', [['1-0 / v', 'x']], [['2-0 / v', 'x']], 0, 1],
  ]) {
    const diff = compareSnapshots(snapshot(a, kind), snapshot(b, kind))
    assert.equal(diff.counts.changed, changed)
    assert.equal(diff.counts.removed, removed)
  }
})

test('structured JSON compares exact numbers, container kinds and escaped paths', () => {
  const a = string('{"n":9007199254740993,"a/b":[1],"~":{},"":2}')
  const b = string('{"":2,"a/b":{"0":1},"n":9007199254740992,"~":[]}')
  const result = compareSnapshots(a, b)
  assert.equal(result.json, true)
  assert.deepEqual(result.rows.filter(r => r.status !== 'same').map(r => r.id), ['$/n', '$/a~1b', '$/~0'])
  assert.equal(result.rows[1].left, '9007199254740993')
  assert.equal(compareSnapshots(a, b, false).json, false)
  const formatted = compareSnapshots(string('{"a": 1, "b":2}'), string('{"b":2,"a":1}'))
  assert.equal(formatted.rawDifferent, true)
  assert.equal(formatted.counts.changed, 0)
})

test('duplicate JSON keys and complexity limits fall back to full raw comparison', () => {
  for (const text of ['{"a":1,"a":2}', '[' + '0,'.repeat(5000) + '0]', '["' + 'x'.repeat(140000) + '"]']) {
    const result = compareSnapshots(string(text), string('[]'))
    assert.equal(result.json, false)
    assert.equal(result.counts.changed, 1)
    assert.equal(result.rows[0].left, text)
  }
})

test('previews stay bounded without hiding late differences', () => {
  const prefix = '😸'.repeat(100000)
  const result = compareSnapshots(string(prefix + 'A'), string(prefix + 'B'))
  const row = previewRow(result.rows[0])
  assert.equal(row.status, 'changed')
  assert.ok(row.left.length < 400 && row.left.endsWith('A') && row.right.endsWith('B'))
})
