// Seconds are converted to a Go time.Duration (signed int64 nanoseconds).
export const MAX_TTL_SECONDS = 9223372036
export const TTL_UNITS = { s: 1, m: 60, h: 3600, d: 86400 }

function localTimestamp(value) {
  if (typeof value !== 'string') return NaN
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value)
  if (!match) return NaN
  const [, year, month, day, hour, minute, second] = match.map(part => Number(part ?? 0))
  const date = new Date(year, month - 1, day, hour, minute, second)
  // Reject dates JS silently normalizes, including gaps at the start of DST.
  if (date.getFullYear() !== year || date.getMonth() + 1 !== month || date.getDate() !== day ||
      date.getHours() !== hour || date.getMinutes() !== minute || date.getSeconds() !== second) return NaN
  return date.getTime()
}

// Re-evaluate after any production/draft confirmation, just before calling Redis.
export function resolveTTL(input, now = Date.now()) {
  if (input === -1 || input?.mode === 'permanent') return -1
  let seconds = input
  if (input?.mode === 'relative') {
    const { amount, unit } = input
    if (typeof amount !== 'string' || !/^\d+$/.test(amount) || !Object.hasOwn(TTL_UNITS, unit)) return null
    seconds = Number(amount) * TTL_UNITS[unit]
  } else if (input?.mode === 'at') {
    seconds = Math.ceil((localTimestamp(input.localTime) - now) / 1000)
  }
  return Number.isSafeInteger(seconds) && seconds > 0 && seconds <= MAX_TTL_SECONDS ? seconds : null
}
