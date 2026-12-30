import assert from 'node:assert/strict'
import test from 'node:test'

import { flattenJsonRows, jsonPathFor, jsonTargetFor, parseJsonTargets, searchJsonRows, timestampPreview } from './jsonTree.js'
import { parseJsonLossless } from './losslessJson.js'

const data = {
  name: 'lite',
  tags: ['a', 'b'],
  nested: { deep: { value: 1 } },
}

function targets(text, match) {
  const hits = []
  for (let i = text.indexOf(match); i !== -1 && hits.length < 20; i = text.indexOf(match, i + match.length)) {
    hits.push({ match, offset: [...text.slice(0, i)].length + 1 })
  }
  const doc = parseJsonTargets(text, hits)
  return hits.map(hit => jsonTargetFor(doc, hit.offset))
}

test('JSON result uses the raw source order, including repeated strings, CRLF, emoji and numeric property names', () => {
  const text = '{"10":"🙂上海",\r\n "2":[{"上海 /~":{"city":"上海上海市"}}]}'
  const all = targets(text, '上海')
  assert.deepEqual(all.map(hit => hit.jsonPath), ['$["10"]', '$["2"][0]["上海 /~"]', '$["2"][0]["上海 /~"].city', '$["2"][0]["上海 /~"].city'])
  assert.deepEqual(all.map(hit => hit.field), [false, true, false, false])
  assert.deepEqual(all[3].ancestors, ['', '/2', '/2/0', '/2/0/上海 ~1~0'])
  assert.deepEqual(all[1].parts, { head: '', match: '上海', tail: ' /~' })
  assert.deepEqual(all[2].parts, { head: '"', match: '上海', tail: '上海市"' })
  assert.deepEqual(all[3].parts, { head: '"上海', match: '上海', tail: '市"' })
})

test('JSON match decodes complete escapes, preserving pointer escaping and special property names', () => {
  const text = String.raw`{"__proto__":{"a.b/~\"\n":{"":"\u4e0a\u6d77\t\ud83d\ude42中文"}}}`
  const [city] = targets(text, String.raw`\u4e0a\u6d77`)
  assert.equal(city.parts.match, '上海')
  assert.equal(city.jsonPath, '$.__proto__["a.b/~\\"\\n"][""]')
  assert.equal(targets(text, '中文')[0].parts.head, '"上海\t🙂')
  assert.equal(targets(text, String.raw`\ud83d\ude42`)[0].parts.match, '🙂')
  assert.equal(targets(text, String.raw`\ud83d`)[0], null)
  assert.equal(targets(text, '4e0a')[0], null)
  assert.equal(targets(text, String.raw`\"`)[0].parts.match, '"')
  assert.equal(targets(text, String.raw`\t`)[0], null)
})

test('JSON match retains exact numeric lexemes, literal tokens and root paths', () => {
  const text = '[9223372036854775807,1.2300e400,-0,true,false,null]'
  for (const [i, match] of ['5807', '2300e400', '-0', 'tru', 'alse', 'ull'].entries()) {
    const [target] = targets(text, match)
    assert.equal(target.jsonPath, `$[${i}]`)
    assert.equal(target.parts.match, match)
  }
  assert.equal(targets(text, '5807')[0].parts.head, '922337203685477')
  assert.equal(targets('  "hello" ', 'ell')[0].jsonPath, '$')
  assert.equal(targets('{"word":"word"}', '"word"')[1].parts.match, 'word')
})

test('unmappable syntax and oversized automatic expansion fall back without inventing a JSON path', () => {
  assert.equal(targets('{"a":"b"}', 'a":"b')[0], null)
  assert.equal(targets('[true,false]', ',')[0], null)
  assert.equal(targets('{"a":"a"}', '"a')[0], null)
  assert.equal(targets(JSON.stringify({ ['x'.repeat(4096)]: 'needle' }), 'needle')[0], null)
  assert.equal(targets(JSON.stringify({ ['x'.repeat(1200)]: [...Array(1000).fill(1), 'needle'] }), 'needle')[0], null)
  assert.equal(targets(JSON.stringify([...Array(10000).fill(0), 'needle']), 'needle')[0], null)
  assert.equal(parseJsonTargets(' '.repeat(131073), []), null)
  assert.equal(parseJsonTargets('[]', Array(21).fill({ offset: 1, match: '[' })), null)
  assert.throws(() => targets('{"x":"one","x":"two"}', 'one'), /Duplicate/)
  assert.throws(() => targets('{"x":"unfinished', 'unfinished'))
})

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
