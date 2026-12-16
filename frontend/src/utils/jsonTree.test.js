import assert from 'node:assert/strict'
import test from 'node:test'

import { flattenJsonRows, jsonPathFor, searchJsonRows, timestampPreview } from './jsonTree.js'
import { parseJsonLossless } from './losslessJson.js'

const data = {
  name: 'lite',
  tags: ['a', 'b'],
  nested: { deep: { value: 1 } },
}

test('nested search matches names and original scalar lexemes without converting numbers', () => {
  const tree = parseJsonLossless('{"name":[{"UserId":9223372036854775807,"exp":1.2300e400},false,null]}')
  for (const [query, path] of [['NAME', '/name'], ['userid', '/name/0/UserId'], ['5807', '/name/0/UserId'], ['00e400', '/name/0/exp'], ['FALSE', '/name/1'], ['null', '/name/2']]) {
    const result = searchJsonRows(tree, query)
    assert.deepEqual(result.rows.map(row => row.path), [path])
    assert.equal(result.limited, false)
  }
  assert.equal(searchJsonRows(tree, 'Infinity').rows.length, 0)
  assert.equal(searchJsonRows(tree, '5808').rows.length, 0)
})

test('JSONPath disambiguates index, numeric field, pointer escapes and quoted names', () => {
  const tree = { items: [{ 0: { '': { 'a.b/~1"\n': true } } }] }
  const rows = flattenJsonRows(tree, () => true)
  assert.equal(jsonPathFor(tree, ''), '$')
  assert.equal(jsonPathFor(tree, rows.at(-1).path), '$.items[0]["0"][""]["a.b/~1\\"\\n"]')
})

test('search distinguishes a partial scan from a complete negative result', () => {
  const result = searchJsonRows([Array(2100).fill('needle'), 'needle'], 'needle')
  assert.equal(result.limited, true)
  assert.equal(result.rows.length, 2000)
  assert.equal(searchJsonRows(Array(100001).fill(false), 'needle').limited, true)
  assert.equal(searchJsonRows({ ['x'.repeat(1024)]: Array(1500).fill(true) }, 'true').limited, true)
})

test('timestamp hints distinguish seconds and milliseconds from unrelated number tokens', () => {
  const seconds = timestampPreview(parseJsonLossless('1735689600'))
  assert.equal(seconds.utc, '2025-01-01 00:00:00')
  const ms = timestampPreview('1735689600123')
  assert.equal(ms.utc, '2025-01-01 00:00:00.123')
  assert.equal(Date.parse(ms.local.replace(' UTC', '').replace(' ', 'T')), 1735689600123)
  for (const token of ['null', 'true', '9223372036854775807', '1735689600.0', '1.7356896e9', '"0123456789"', '"1735689600x"']) {
    assert.equal(timestampPreview(parseJsonLossless(token)), null)
  }
})

test('flattenJsonRows: 默认只展开根节点', () => {
  const rows = flattenJsonRows(data, (path) => path === '')
  assert.deepEqual(
    rows.map((row) => row.depth + ':' + (row.label === null ? '<root>' : row.label)),
    ['0:<root>', '1:name', '1:tags', '1:nested']
  )
})

test('flattenJsonRows: 展开子节点后按顺序插入子行', () => {
  const expanded = new Set(['', '/tags', '/nested'])
  const rows = flattenJsonRows(data, (path) => expanded.has(path))
  assert.deepEqual(
    rows.map((row) => row.depth + ':' + (row.label === null ? '<root>' : row.label)),
    ['0:<root>', '1:name', '1:tags', '2:0', '2:1', '1:nested', '2:deep']
  )
})

test('flattenJsonRows: 叶子行带 isContainer=false，容器行带 true', () => {
  const rows = flattenJsonRows(data, (path) => path === '')
  const byLabel = Object.fromEntries(rows.map((row) => [String(row.label), row]))
  assert.equal(byLabel.name.isContainer, false)
  assert.equal(byLabel.tags.isContainer, true)
  assert.equal(byLabel['<root>'], undefined)
  assert.equal(rows[0].isContainer, true)
})

test('flattenJsonRows: key 里的 / 和 ~ 不会破坏路径', () => {
  const tricky = { 'a/b': { 'c~d': 1 } }
  const rows = flattenJsonRows(tricky, () => true)
  assert.deepEqual(
    rows.map((row) => row.path),
    ['', '/a~1b', '/a~1b/c~0d']
  )
})
