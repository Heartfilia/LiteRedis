import { JsonNumber, parseJsonLossless } from './losslessJson.js'

/**
 * 把 JSON 按展开状态压平成可见行，供窗口化渲染使用。
 * path 用 JSON Pointer 风格的转义，避免 key 里带 / 或 ~ 时撞车。
 */
export function flattenJsonRows(data, isExpanded = () => false) {
  const rows = []
  walk(data, null, '', 0, (row) => {
    rows.push(row)
    return row.isContainer && isExpanded(row.path, row.depth)
  })
  return rows
}

function escapeKey(key) {
  return String(key).replace(/~/g, '~0').replace(/\//g, '~1')
}

// Map only the retained String matches. Source offsets count Unicode code
// points; token slices and DOM text use UTF-16. No full per-node index.
export function parseJsonTargets(text, hits) {
  if (text.length > 128 * 1024 || hits.length > 20) return null
  const ranges = []
  let pos = 1, start = 0
  for (const hit of hits) {
    if (!Number.isInteger(hit.offset) || hit.offset < pos || !hit.match) continue
    while (pos < hit.offset && start < text.length) {
      start += text.codePointAt(start) > 0xffff ? 2 : 1
      pos++
    }
    if (text.startsWith(hit.match, start)) ranges.push({ offset: hit.offset, start, end: start + hit.match.length })
  }
  const targets = new Map()
  let index = 0
  const data = parseJsonLossless(text, (raw, from, path, field) => {
    const to = from + raw.length
    while (index < ranges.length && ranges[index].start < to) {
      const range = ranges[index++]
      if (range.start < from || range.end > to) continue
      const pointer = path.length ? '/' + path.map(escapeKey).join('/') : ''
      if (pointer.length > 4096) continue
      targets.set(range.offset, { path: pointer, field, raw, start: range.start - from, end: range.end - from })
    }
  })
  return { data, targets }
}

// Tree strings display decoded characters. A partial escape or half of a
// surrogate pair has no faithful selection in the decoded text.
function decodedParts({ raw, start, end, field }) {
  if (raw[0] !== '"') return { head: raw.slice(0, start), match: raw.slice(start, end), tail: raw.slice(end) }
  if (start === 0 && end === raw.length) { start++; end-- }
  if (start < 1 || end >= raw.length || start >= end) return null
  const decode = token => JSON.parse(`"${token}"`)
  try {
    const head = decode(raw.slice(1, start))
    const match = decode(raw.slice(start, end))
    const tail = decode(raw.slice(end, -1))
    const split = (a, b) => /[\uD800-\uDBFF]$/.test(a) && /^[\uDC00-\uDFFF]/.test(b)
    if (split(head, match) || split(match, tail) || !match.trim()) return null
    const quote = field ? '' : '"'
    return { head: quote + head, match, tail: tail + quote }
  } catch {
    return null
  }
}

export function jsonTargetFor(document, offset) {
  const target = document?.targets.get(offset)
  if (!target) return null
  const parts = decodedParts(target)
  if (!parts) return null
  // Expanding a long shared prefix for thousands of siblings can cost far
  // more than the original document. Bound automatic expansion separately.
  let parent = document.data, pointer = '', rows = 1, pathBudget = 1024 * 1024
  const ancestors = []
  for (const segment of target.path.split('/').slice(1)) {
    const count = Array.isArray(parent) ? parent.length : Object.keys(parent).length
    rows += count
    pathBudget -= count * (pointer.length + 1)
    if (rows > 10000 || pathBudget < 0) return null
    ancestors.push(pointer)
    pointer += '/' + segment
    parent = parent[segment.replace(/~1/g, '/').replace(/~0/g, '~')]
  }
  return { path: target.path, field: target.field, parts, ancestors, jsonPath: jsonPathFor(document.data, target.path) }
}

function walk(value, label, path, depth, visit) {
  const isContainer = value !== null && typeof value === 'object' && !(value instanceof JsonNumber)
  // false skips children, 'stop' terminates the entire traversal.
  const action = visit({ path, label, value, depth, isContainer })
  if (action === 'stop') return 'stop'
  if (!isContainer || !action) return
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index++) {
      if (walk(value[index], index, path + '/' + index, depth + 1, visit) === 'stop') return 'stop'
    }
    return
  }
  for (const key of Object.keys(value)) {
    if (walk(value[key], key, path + '/' + escapeKey(key), depth + 1, visit) === 'stop') return 'stop'
  }
}

// Resolve each parent so that a property named "0" isn't treated as an array index.
export function jsonPathFor(data, pointer) {
  let path = '$'
  for (const part of pointer.split('/').slice(1)) {
    const key = part.replace(/~1/g, '/').replace(/~0/g, '~')
    if (Array.isArray(data)) path += `[${key}]`
    else path += /^[a-zA-Z_]\w*$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`
    data = data[key]
  }
  return path
}

// Search the parsed value, not the currently expanded or rendered window. A long
// shared ancestor can cost more to repeat in the results than the entire input.
export function searchJsonRows(data, query) {
  const needle = query.toLowerCase()
  const rows = []
  let nodes = 100000
  let pathBudget = 1024 * 1024
  const result = needle && walk(data, null, '', 0, (row) => {
    if (--nodes < 0) return 'stop'
    const name = typeof row.label === 'string' && row.label.toLowerCase().includes(needle)
    const value = !row.isContainer && String(row.value).toLowerCase().includes(needle)
    if (name || value) {
      if (rows.length >= 2000 || row.path.length > pathBudget) return 'stop'
      rows.push(row)
      pathBudget -= row.path.length
    }
    return true
  })
  return { rows, limited: result === 'stop' }
}

export function timestampPreview(value) {
  const raw = value instanceof JsonNumber ? value.raw : value
  if (typeof raw !== 'string' || !/^[1-9]\d{9}(?:\d{3})?$/.test(raw)) return null
  const seconds = raw.length === 10
  const date = new Date(Number(raw) * (seconds ? 1000 : 1))
  const offset = -date.getTimezoneOffset()
  const pad = n => String(n).padStart(2, '0')
  const zone = `${offset < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`
  const format = d => d.toISOString().slice(0, seconds ? 19 : 23).replace('T', ' ')
  return { seconds, local: `${format(new Date(date.getTime() + offset * 60000))} UTC${zone}`, utc: format(date) }
}
