import { JsonNumber } from './losslessJson.js'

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
