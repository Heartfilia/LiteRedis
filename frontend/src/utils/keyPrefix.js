// Suggest a namespace up to the last shared colon, or the literal shared
// prefix for names without a separator. Never suggest a whole key or half
// of a surrogate pair. The result is editable in the dialog.
export function commonKeyPrefix(keys) {
  let prefix = keys[0] || ''
  for (let n = 1; n < keys.length && prefix; n++) {
    const key = keys[n]
    let i = 0
    while (i < prefix.length && prefix[i] === key[i]) i++
    prefix = prefix.slice(0, i)
  }
  const colon = prefix.lastIndexOf(':')
  if (colon >= 0) prefix = prefix.slice(0, colon + 1)
  if (/[\uD800-\uDBFF]$/.test(prefix)) prefix = prefix.slice(0, -1)
  if (!prefix.trim() || /[\r\n]/.test(prefix) || keys.includes(prefix)) return ''
  return prefix
}

export function prefixCandidates(keys, mode, from) {
  if (mode === 'add' && from === '') return keys
  if (mode !== 'replace' || !from.trim()) return []
  return keys.filter(key => key.startsWith(from))
}

// Only accept a complete response for the exact selection and transformation.
export function validPrefixRows(rows, keys, from, to) {
  if (!Array.isArray(rows) || rows.length !== keys.length) return false
  return keys.every((key, i) => {
    const row = rows[i]
    if (row?.key !== key) return false
    if (!key.startsWith(from)) return row.status === 'unmatched' && row.target === ''
    return row.target === to + key.slice(from.length) && ['ready', 'conflict', 'missing', 'cross_slot'].includes(row.status)
  })
}
