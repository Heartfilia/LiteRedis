// Matches Go's searchAnchor on the UTF-8 bytes of a complete snapshot row.
// Display only: short excerpts and truncated field names are not identities.
const encoder = new TextEncoder()
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0)
  return n
})

export function valueAnchor(identity, value) {
  let crc = -1
  for (const byte of encoder.encode(`${identity}\0${value}`)) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]
  return ((crc ^ -1) >>> 0).toString(16)
}

// Go uses strconv.FormatFloat(score, 'g', -1, 64) for searchable scores.
export function scoreText(score) {
  if (!Number.isFinite(score)) return ''
  if (Object.is(score, -0)) return '-0'
  const abs = Math.abs(score)
  return abs >= 1e6 || (abs && abs < 1e-4)
    ? score.toExponential().replace(/e([+-])(\d)$/, (_, sign, digit) => `e${sign}0${digit}`) : String(score)
}

// Offsets are one-based Unicode code points. Slice in UTF-16 only after
// walking the code points, before a textarea normalizes CRLF to LF.
function splitAtHit(hit, text) {
  if (!Number.isInteger(hit.offset) || hit.offset < 1 || !hit.match) return null
  let start = 0
  for (let i = 1; i < hit.offset; i++) {
    if (start >= text.length) return null
    start += text.codePointAt(start) > 0xffff ? 2 : 1
  }
  if (!text.startsWith(hit.match, start)) return null
  return { head: text.slice(0, start), match: hit.match, tail: text.slice(start + hit.match.length) }
}

export function locateString(hit, text) {
  if (hit.kind !== 'text' || text.length > 131072 || valueAnchor('', text) !== hit.anchor) return null
  return splitAtHit(hit, text)
}

// A Stream location starts with the entire ID. Only the field suffix may
// be abbreviated; field names can themselves contain the separator.
export function streamHitID(hit) {
  if (typeof hit.location !== 'string') return null
  const separator = hit.location.indexOf(' / ')
  if (hit.kind === 'stream_value' && separator > 0) return hit.location.slice(0, separator)
  if (hit.kind === 'stream_field' && separator === -1) return hit.location
  return null
}

function streamLocationMatches(identity, location) {
  if (identity === location) return true
  if (!location.endsWith('…')) return false
  const prefix = location.slice(0, -1)
  return identity.startsWith(prefix) && identity.length > prefix.length && [...prefix].length === 64
}

// Work on the editor's current display order, never fetch another page or
// replace the tab's own search. Bound work if the key grew since the search.
export function locateRow(hit, items, indices) {
  const entryID = hit.type === 'stream' ? streamHitID(hit) : null
  let found = null, remaining = 256 * 1024
  const check = (index, identity, value, text, field) => {
    remaining -= identity.length + value.length
    if (remaining < 0 || identity.includes('\0') || value.includes('\0')) return
    if (valueAnchor(identity, value) !== hit.anchor) return
    const parts = splitAtHit(hit, text)
    if (parts) found = { ...parts, index, field, kind: hit.kind, entryID }
  }
  for (let i = 0; i < Math.min(items.length, 1000) && remaining >= 0 && !found; i++) {
    const item = items[i]
    switch (hit.type) {
      case 'hash':
        check(i, item[0], item[1], hit.kind === 'field' ? item[0] : item[1])
        break
      case 'list':
        if (indices[i] >= 0 && String(indices[i]) === hit.location) check(i, hit.location, item, item)
        break
      case 'set':
        check(i, item, '✓', item)
        break
      case 'zset': {
        const score = scoreText(item.score)
        check(i, item.member, score, hit.kind === 'score' ? score : item.member)
        break
      }
      case 'stream':
        if (!entryID || entryID !== item.id) break
        for (const [key, value] of Object.entries(item.fields || {})) {
          const identity = `${item.id} / ${key}`
          if (typeof value !== 'string' || (hit.kind === 'stream_value' && !streamLocationMatches(identity, hit.location))) continue
          check(i, identity, value, hit.kind === 'stream_field' ? key : value, key)
          if (found || remaining < 0) break
        }
        break
    }
  }
  return found
}
