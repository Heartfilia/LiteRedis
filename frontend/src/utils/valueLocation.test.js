import test from 'node:test'
import assert from 'node:assert/strict'
import { locateRow, locateString, valueAnchor, scoreText } from './valueLocation.js'

test('editor anchors and Unicode offsets match Go snapshot fixtures', () => {
  const text = '甲🙂上海.a* 后文'
  const hit = { kind: 'text', match: '上海.a*', offset: 3, anchor: 'f6602a5b' }
  assert.deepEqual(locateString(hit, text), { head: '甲🙂', match: hit.match, tail: ' 后文' })
  assert.equal(locateString(hit, text + 'changed'), null)
  assert.equal(locateString({ ...hit, offset: 4 }, text), null)
  assert.equal(locateString({ ...hit, anchor: '' }, text), null)
  const multiline = 'ab\r\n🙂\nend'
  assert.equal(locateString({ ...hit, match: 'end', offset: 7, anchor: valueAnchor('', multiline) }, multiline).head, 'ab\r\n🙂\n')
})

test('collection matches use the exact indexed row, member, score or stream field', () => {
  const match = '上海.A*'
  for (const [type, kind, location, anchor, rows] of [
    ['hash', 'value', 'addr', '550366fc', [['other', match], ['addr', match]]],
    ['list', 'index', '1', '545958d9', [match, match]],
    ['set', 'member', '', 'aca7198d', [match + '1', match]],
    ['zset', 'member', '3.125', 'c94e393a', [{ member: match + '1', score: 3.125 }, { member: match, score: 3.125 }]],
    ['stream', 'stream_value', '5-0 / addr', '724bda7', [{ id: '6-0', fields: { addr: match } }, { id: '5-0', fields: { other: match, addr: match } }]],
  ]) {
    const hit = { type, kind, location, anchor, match, offset: 1 }
    const mark = locateRow(hit, rows, [3, 1])
    assert.equal(mark.index, 1, type)
    if (type === 'stream') assert.equal(mark.field, 'addr')
    assert.equal(locateRow(hit, rows.slice(0, 1), [3]), null)
  }
  const listHit = { type: 'list', kind: 'index', location: '599', offset: 7, match: 'item 599', anchor: 'a226b5ef' }
  assert.equal(locateRow(listHit, ['A/DB2 item 599'], [599]).index, 0)
  assert.equal(locateRow(listHit, ['A/DB2 item 599'], [-1]), null)
})

test('truncated identity and repeated snippets cannot redirect to another field', () => {
  const prefix = '长'.repeat(70)
  const hit = { type: 'hash', kind: 'value', location: prefix.slice(0, 64) + '…', match: 'x', offset: 1, anchor: valueAnchor(prefix + '2', 'x') }
  assert.equal(locateRow(hit, [[prefix + '1', 'x'], [prefix + '2', 'x']]).index, 1)
  assert.equal(locateRow(hit, [[prefix + '1', 'x'], [prefix + '2', 'x ']]), null)
})

test('score rendering follows the Redis search representation including exponents', () => {
  assert.deepEqual([0, -0, 42, 0.0001, 1e-5, 1.234e6, 1.12e12].map(scoreText), ['0', '-0', '42', '0.0001', '1e-05', '1.234e+06', '1.12e+12'])
  const hit = { type: 'zset', kind: 'score', location: 'a', offset: 3, match: '-05', anchor: valueAnchor('a', '1e-05') }
  assert.equal(locateRow(hit, [{ member: 'b', score: 1e-5 }, { member: 'a', score: 1e-5 }]).index, 1)
})
