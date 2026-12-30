// One candidate per key, even if several visible search groups contain it.
// The backend independently enforces these limits from the saved profile.
const MiB = 1024 * 1024
const limits = {
  development: { keys: 1000, batch: 16, interval: 80, perKeyKiB: 128, bytes: 32 * MiB },
  staging: { keys: 500, batch: 10, interval: 150, perKeyKiB: 128, bytes: 16 * MiB },
  production: { keys: 100, batch: 5, interval: 300, perKeyKiB: 64, bytes: 5 * MiB },
}

export function valueLimits(environment) {
  if (!environment) return limits.staging
  return Object.hasOwn(limits, environment) ? limits[environment] : limits.production
}

export function formatSearchBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  const unit = bytes < MiB ? 1024 : MiB
  // Avoid rounding up to the budget when there are still bytes available.
  return `${Math.floor(bytes * 100 / unit) / 100} ${unit === MiB ? 'MiB' : 'KiB'}`
}
const encoder = new TextEncoder()

export function valueCandidates(sessions, prefix, type) {
  const unique = new Map()
  for (const session of sessions) {
    for (const { name, type: kind } of session.keys) {
      if (!name?.startsWith(prefix) || (type && kind !== type) || unique.has(name)) continue
      unique.set(name, { name, type: kind || '' })
    }
  }
  return [...unique.values()]
}

export function validValueQuery(query) {
  return !!query.trim() && encoder.encode(query).length <= 512
}

const skips = ['missing', 'changed', 'binary', 'unsupported', 'limit', 'denied', 'no_memory', 'incomplete', 'read_failed']
const locations = {
  string: ['text'], hash: ['field', 'value'], list: ['index'], set: ['member'],
  zset: ['member', 'score'], stream: ['stream_field', 'stream_value'],
}

function validMatch(hit, type) {
  return hit && Object.hasOwn(locations, type) && locations[type].includes(hit.kind) &&
    typeof hit.match === 'string' && hit.match.length > 0 && hit.match.length <= 1024 &&
    Number.isInteger(hit.offset) && hit.offset > 0 && hit.offset <= 131072 &&
    [hit.before, hit.after, hit.location].every(s => s === undefined || (typeof s === 'string' && s.length <= 129)) &&
    (hit.kind !== 'index' || (typeof hit.location === 'string' && /^(0|[1-9]\d{0,2})$/.test(hit.location)))
}

// Only the first hit is inline. Keep the backend's order and count, including
// occurrences for which no excerpt fit. A single-hit legacy reply is valid.
export function matchGroup({ key, type, state, match_count = 1, additional = [], ...first }) {
  return { key, type, state, count: match_count, matches: [first, ...additional], index: 0 }
}

export function selectedMatch(group) {
  return { ...group.matches[group.index], key: group.key, type: group.type, group }
}

function validRows(rows, keys) {
  return Array.isArray(rows) && rows.length === keys.length && rows.every((row, i) => {
    if (row?.key !== keys[i].name) return false
    if (row.state !== 'match' && (row.additional !== undefined || row.match_count)) return false
    if (skips.includes(row.state)) return true
    if (row.type !== keys[i].type) return false
    if (row.state === 'miss') return true
    if (row.state !== 'match' || !validMatch(row, row.type)) return false
    if (row.match_count === undefined) return row.additional === undefined
    if (row.additional !== undefined && (!Array.isArray(row.additional) || row.additional.length > 19)) return false
    const { count, matches } = matchGroup(row)
    return Number.isSafeInteger(count) && count >= matches.length && count <= 160000 &&
      matches.every(hit => validMatch(hit, row.type) && typeof hit.anchor === 'string' && /^[a-f0-9]{1,8}$/.test(hit.anchor)) &&
      encoder.encode(JSON.stringify(matches)).length <= 4096
  })
}

// Never issue a second request while the previous batch is running. A stop or
// scope change also discards a reply that was already on its way to the WebView.
export async function runValueSearch(keys, { environment, send, current, progress, pause = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  const policy = valueLimits(environment)
  if (!keys.length || keys.length > policy.keys) return 'invalid'
  const safe = new Set(keys.filter(k => k.name.length > 0 && k.name.length <= 4096 && encoder.encode(k.name).length <= 4096 && !k.name.includes('\uFFFD')))
  let offset = 0, bytes = 0, delay = policy.interval
  for (let i = 0; i < keys.length; i += policy.batch) {
    if (i) await pause(delay)
    if (!current()) return 'stopped'
    const batch = keys.slice(i, i + policy.batch)
    const readable = batch.filter(key => safe.has(key))
    let rows = []
    if (readable.length) {
      let result
      try { result = await send(readable, offset, safe.size) } catch { return 'failed' }
      if (!current()) return 'stopped'
      if (result?.code === 'target_changed' || result?.code === 'busy') return result.code
      if (!Number.isSafeInteger(result?.read_bytes) || result.read_bytes < bytes || result.read_bytes > policy.bytes) return 'failed'
      bytes = result.read_bytes
      if (result.code && !(result.code === 'budget' && result.rows?.length)) {
        progress([], bytes, delay)
        return ['timeout', 'stopped', 'budget'].includes(result.code) ? result.code : 'failed'
      }
      if (!validRows(result.rows, readable) || !Number.isInteger(result.delay_ms) ||
          result.delay_ms < policy.interval || result.delay_ms > 2000 || (result.code === 'budget' && bytes !== policy.bytes)) return 'failed'
      delay = result.delay_ms
      offset += readable.length
      rows = result.rows
    }
    let index = 0
    progress(batch.map(key => key === readable[index] ? rows[index++] : { key: key.name, type: key.type, state: 'name' }), bytes, delay)
    if (bytes >= policy.bytes && offset < safe.size) return 'budget'
  }
  return 'done'
}
