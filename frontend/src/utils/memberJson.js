import { parseJsonTargets } from './jsonTree.js'

// The row locator has already checked the current data, original List index
// and row anchor. Its three parts cover the whole cell, unlike the excerpt.
export function memberJsonText(location) {
  const { hit, mark } = location || {}
  if (!mark || !hit?.anchor || mark.kind !== hit.kind) return null
  const eligible = (hit.type === 'hash' && hit.kind === 'value') ||
    (hit.type === 'list' && hit.kind === 'index') ||
    (hit.type === 'stream' && hit.kind === 'stream_value' && !!mark.entryID && typeof mark.field === 'string') ||
    ((hit.type === 'set' || hit.type === 'zset') && hit.kind === 'member')
  if (!eligible || mark.head.length + mark.match.length + mark.tail.length > 128 * 1024) return null
  const text = mark.head + mark.match + mark.tail
  return /^\s*(?:\[|\{)/.test(text) ? text : null
}

// Offsets restart in every field/member. Keep the original positions in the
// key's cursor so navigating inside this document also updates the key view.
export function memberJsonDocument(text, matches, anchor, kind, location) {
  if (!text || !matches?.length || matches.length > 20) return null
  const indices = []
  const local = matches.filter((hit, index) => {
    if (hit.anchor !== anchor || hit.kind !== kind || hit.location !== location) return false
    indices.push(index)
    return true
  })
  if (!indices.length) return null
  try {
    const doc = parseJsonTargets(text, local)
    return doc && { ...doc, indices }
  } catch {
    return null
  }
}
