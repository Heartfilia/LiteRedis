import { buildKeyTree } from './keyTree.js'

export const KEY_TYPES = ['string', 'hash', 'list', 'set', 'zset', 'stream']

export function newKeyFilter() {
  return {
    type: '', ttl: '', ttlMin: '', ttlMax: '', sizeMin: '', sizeMax: '',
    countMin: '', countMax: '', sort: '', desc: false,
  }
}

// A blank endpoint is unbounded. Never coerce invalid text or a missing value to 0.
export function parseKeyFilter(draft) {
  const filter = { ...draft }
  if (filter.ttl !== 'range') filter.ttlMin = filter.ttlMax = ''
  if (!filter.sort) filter.desc = false
  for (const field of ['ttl', 'size', 'count']) {
    const min = String(filter[field + 'Min']).trim()
    const max = String(filter[field + 'Max']).trim()
    for (const value of [min, max]) {
      if (value && (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))) return { error: 'number' }
    }
    if (min && max && Number(min) > Number(max)) return { error: 'order' }
    filter[field + 'Min'] = min ? Number(min) : ''
    filter[field + 'Max'] = max ? Number(max) : ''
  }
  return { filter: Object.values(filter).some(value => value !== '' && value !== false) ? filter : null }
}

// SCAN only fetches TYPE and TTL; its count: 0 is a placeholder, not a measurement.
// InspectLoadedKeys explicitly supplies bytes (including -1 when unavailable).
export function metric(key, field) {
  if (field === 'name') return key.name
  if (field === 'type') return key.type
  if (field === 'ttl') return key.ttl === -1 ? Infinity : nonNegative(key.ttl)
  if (field === 'size') return nonNegative(key.bytes)
  if (field === 'count' && (key.bytes != null || key.count > 0)) return nonNegative(key.count)
  return null
}

function nonNegative(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null
}

function matches(key, filter) {
  if (filter.type && key.type !== filter.type) return false
  if (filter.ttl === 'persistent' && key.ttl !== -1) return false
  if (filter.ttl === 'range' && nonNegative(key.ttl) == null) return false
  for (const field of ['ttl', 'size', 'count']) {
    const min = filter[field + 'Min']
    const max = filter[field + 'Max']
    if (min === '' && max === '') continue
    const value = metric(key, field)
    if (value == null || (min !== '' && value < min) || (max !== '' && value > max)) return false
  }
  return true
}

function compareKeys(a, b, filter) {
  const left = metric(a, filter.sort)
  const right = metric(b, filter.sort)
  // Missing measurements always sort last, even in descending order.
  if (left == null || right == null) return Number(left == null) - Number(right == null)
  const order = typeof left === 'string' ? left.localeCompare(right) : left === right ? 0 : left - right
  return filter.desc ? -order : order
}

function sortTree(nodes, ranks) {
  // Keep the normal folders-first layout. Only sort siblings within each directory.
  nodes.sort((a, b) => a.isLeaf && b.isLeaf
    ? ranks.get(a.fullPath) - ranks.get(b.fullPath)
    : Number(a.isLeaf) - Number(b.isLeaf))
  for (const node of nodes) {
    if (!node.isLeaf) sortTree(node.children, ranks)
  }
}

// Both rendering and Shift selection consume this projection. Never replace the raw
// session, so pagination keeps the original cursor, including on zero matches.
export function projectKeySession(source, filter, flat) {
  const loaded = source.keys || []
  const keys = filter ? loaded.filter(key => matches(key, filter)) : loaded
  if (filter?.sort) keys.sort((a, b) => compareKeys(a, b, filter))
  let treeData
  if (flat) {
    treeData = keys.map(key => ({
      label: key.name, fullPath: key.name, isLeaf: true, keyType: key.type,
      ttl: key.ttl, children: [], count: 1,
    }))
  } else {
    treeData = buildKeyTree(keys)
    if (filter?.sort) sortTree(treeData, new Map(keys.map((key, index) => [key.name, index])))
  }
  return { ...source, keys, treeData, loadedCount: loaded.length }
}

// SCAN includes type and TTL, but not reliable size or element counts.
export function needsKeyMeasurements(filter) {
  return filter && (['size', 'count'].includes(filter.sort) ||
    ['sizeMin', 'sizeMax', 'countMin', 'countMax'].some(field => Number.isFinite(filter[field])))
}

// Measure only the supplied rows. Never scan ahead or publish partial batches.
export async function measureKeyRows(activeConnID, currentDB, keys, stale, onProgress) {
  const names = [...new Set(keys.map(key => key.name))]
  const measurements = new Map()
  for (let i = 0; i < names.length; i += 500) {
    if (stale()) return null
    const batch = names.slice(i, i + 500)
    const result = await window.go.main.App.InspectLoadedKeys(activeConnID, currentDB, batch)
    if (stale()) return null
    if (!Array.isArray(result) || result.length !== batch.length) throw new Error('Incomplete metadata')
    for (const row of result) measurements.set(row.name, row)
    if (!batch.every(name => measurements.has(name))) throw new Error('Unexpected key names')
    onProgress?.(i + batch.length, names.length)
  }
  return rows => rows.map(key => measurements.get(key.name)).filter(row => row.type !== 'none' && row.ttl !== -2)
}

export async function inspectLoadedKeys(store, signal, onProgress) {
  const { activeConnID, currentDB, keyFilterScope, displaySessions } = store
  const stale = () => signal.aborted || store.keyFilterScope !== keyFilterScope ||
    store.displaySessions.some((session, i) => session !== displaySessions[i])
  const measured = await measureKeyRows(activeConnID, currentDB, displaySessions.flatMap(s => s.keys), stale, onProgress)
  if (!measured || stale()) return false
  store.searchSessions = store.searchSessions.map(session => {
    if (!displaySessions.includes(session)) return session
    const keys = measured(session.keys)
    return { ...session, keys, treeData: buildKeyTree(keys) }
  })
  store.pruneFilteredSelection()
  return true
}
