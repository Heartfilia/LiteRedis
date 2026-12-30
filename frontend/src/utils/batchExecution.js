// Match the backend pipeline size. Stop only between calls: cancelling an
// in-flight write would lose its reply and make the result ambiguous.
export const BATCH_SIZE = 200
export const batchStatuses = ['success', 'skipped', 'failed', 'unknown', 'unexecuted']

export function planBatchKeys(rows, keys, persist) {
  if (!Array.isArray(rows) || rows.length !== keys.length || !rows.every((row, i) =>
    row?.key === keys[i] && Number.isSafeInteger(row.ttl) && row.ttl >= -2)) return null
  return rows.map(({ key, ttl }) => ({ key, ttl,
    status: ttl === -2 ? 'missing' : persist && ttl === -1 ? 'persistent' : 'ready',
  }))
}

export function mergeBatchOutcomes(previous, plan, outcomes) {
  const byKey = new Map(outcomes.map(row => [row.key, row]))
  for (const row of plan) {
    if (row.status !== 'ready') byKey.set(row.key, { key: row.key, status: 'skipped', code: row.status })
  }
  return (previous || plan).map(row => {
    const outcome = byKey.get(row.key)
    if (outcome) return { ...outcome, target: row.target }
    if (previous) return row
    return { key: row.key, target: row.target, status: 'unknown', code: 'outcome_unknown' }
  })
}

function validOutcomes(result, keys) {
  const rows = result?.outcomes
  return Array.isArray(rows) && rows.length === keys.length &&
    rows.every((row, i) => row?.key === keys[i] && batchStatuses.includes(row.status) &&
      (!['outcome_unknown', 'partial_possible'].includes(row.code) || row.status === 'unknown')) &&
    rows.filter(row => row.status === 'success').length === result.affected
}

export async function runKeyBatches(keys, send, { stillCurrent, signal, onProgress }) {
  const outcomes = []
  let code = ''
  let message = ''
  for (let i = 0; i < keys.length; i += BATCH_SIZE) {
    if (signal?.aborted) { code = 'stopped'; break }
    if (!stillCurrent()) { code = 'target_changed'; break }
    const batch = keys.slice(i, i + BATCH_SIZE)
    onProgress?.({ done: i, submitted: i + batch.length, total: keys.length })
    let result
    try { result = await send(batch) } catch { /* Missing bridge replies are unknown. */ }
    if (!validOutcomes(result, batch)) {
      // Only these validation failures are returned before submitting commands.
      if (!result?.success && !result?.affected && !result?.outcomes?.length &&
        ['target_changed', 'invalid', 'invalid_ttl', 'rejected'].includes(result?.code)) {
        code = result.code
        message = result.message
        break
      }
      code = 'outcome_unknown'
      outcomes.push(...batch.map(key => ({ key, status: 'unknown', code })))
    } else {
      outcomes.push(...result.outcomes)
      message = result.message
      if (['partial_possible', 'outcome_unknown'].includes(result.code)) code = result.code
      else if (result.outcomes.some(row => row.status === 'unknown')) code = 'outcome_unknown'
      else if (!result.success || result.outcomes.some(row => row.status === 'failed' || row.status === 'unexecuted')) code = result.code || 'rejected'
    }
    onProgress?.({ done: outcomes.length, submitted: outcomes.length, total: keys.length })
    if (code) break
  }
  const reason = ['target_changed', 'stopped', 'invalid', 'invalid_ttl'].includes(code) ? code : 'interrupted'
  for (const key of keys.slice(outcomes.length)) outcomes.push({ key, status: 'unexecuted', code: reason })
  return { success: !code, code, message, outcomes, affected: outcomes.filter(row => row.status === 'success').length }
}
