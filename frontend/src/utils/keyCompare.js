import { JsonNumber, parseJsonLossless, stringifyJsonLossless } from './losslessJson.js'

// JSON Pointer paths are injective even for empty names, '/' and '~'. Keep
// container rows, or {"0":1} and [1] (and empty objects/arrays) would collide.
function jsonRows(text) {
  if (text.length > 128 * 1024 || !/^\s*[{[]/.test(text)) return null
  const rows = []
  let pathBudget = 1024 * 1024
  function visit(value, path) {
    pathBudget -= path.length
    if (pathBudget < 0 || rows.length >= 5000) throw new Error('JSON comparison limit')
    if (value === null || typeof value !== 'object' || value instanceof JsonNumber) {
      rows.push([path, stringifyJsonLossless(value)])
      return
    }
    rows.push([path, Array.isArray(value) ? '[]' : '{}'])
    for (const key of Object.keys(value)) {
      visit(value[key], path + '/' + key.replace(/~/g, '~0').replace(/\//g, '~1'))
    }
  }
  try {
    visit(parseJsonLossless(text), '$')
    return rows
  } catch {
    return null // Duplicated keys, deep or large JSON: compare the original text.
  }
}

export function compareSnapshots(left, right, structured = true) {
  if (left?.state !== 'ok' || right?.state !== 'ok' || left.type !== right.type) return null
  let a = left.rows
  let b = right.rows
  let json = false
  let rawDifferent = false
  if (left.type === 'string') {
    rawDifferent = a[0][1] !== b[0][1]
    if (structured) {
      const l = jsonRows(a[0][1])
      const r = jsonRows(b[0][1])
      if (l && r) { a = l; b = r; json = true }
    }
  }
  const before = new Map(a)
  const after = new Map(b)
  const counts = { added: 0, removed: 0, changed: 0, same: 0 }
  const rows = []
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const l = before.get(id)
    const r = after.get(id)
    const status = !before.has(id) ? 'added' : !after.has(id) ? 'removed' : l === r ? 'same' : 'changed'
    counts[status]++
    rows.push({ id, left: l, right: r, status })
  }
  return { rows, counts, json, rawDifferent }
}

// Clip only after comparing full values. Show the first difference in context
// even when the two values share a very long prefix.
export function previewRow(row) {
  let offset = 0
  if (row.status === 'changed') {
    while (offset < row.left.length && row.left[offset] === row.right[offset]) offset++
  }
  const clip = (text, start) => {
    if (text === undefined) return null
    if (text === '') return '""'
    start = Math.min(start, Math.max(0, text.length - 384))
    let end = start + 384
    if (start && /[\uDC00-\uDFFF]/.test(text[start])) start--
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--
    return (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '')
  }
  const start = Math.max(0, offset - 96)
  return { id: clip(row.id, 0), left: clip(row.left, start), right: clip(row.right, start), status: row.status }
}
