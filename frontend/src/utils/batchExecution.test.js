import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeBatchOutcomes, BATCH_SIZE, runKeyBatches, planBatchKeys } from './batchExecution.js'

const keys = Array.from({ length: 2 * BATCH_SIZE + 1 }, (_, i) => `src:${i}`)
const success = batch => ({ success: true, affected: batch.length, outcomes: batch.map(key => ({ key, status: 'success' })) })

test('reports progress per pipeline without overlapping or repeating any input', async () => {
  const calls = [], progress = []
  const result = await runKeyBatches(keys, async batch => { calls.push(batch); return success(batch) }, {
    stillCurrent: () => true, onProgress: state => progress.push(state.done),
  })
  assert.deepEqual(calls.flat(), keys)
  assert.deepEqual(progress, [0, 200, 200, 400, 400, 401])
  assert.equal(result.affected, keys.length)
})

test('checks the target between batches and records remaining keys as not run', async () => {
  let calls = 0
  const result = await runKeyBatches(keys, async batch => { calls++; return success(batch) }, { stillCurrent: () => calls < 1 })
  assert.equal(calls, 1)
  assert.equal(result.code, 'target_changed')
  assert.equal(result.affected, BATCH_SIZE)
  assert.ok(result.outcomes.slice(BATCH_SIZE).every(row => row.status === 'unexecuted' && row.code === 'target_changed'))
})

test('a missing or mismatched reply makes only the submitted batch unknown and stops the rest', async () => {
  for (const lost of [() => { throw new Error('lost reply') }, batch => success(batch.slice(1)), batch => success([...batch].reverse())]) {
    let calls = 0
    const result = await runKeyBatches(keys, batch => ++calls === 1 ? success(batch) : lost(batch), { stillCurrent: () => true })
    assert.equal(calls, 2)
    assert.equal(result.code, 'outcome_unknown')
    assert.equal(result.affected, 200)
    assert.equal(result.outcomes.filter(row => row.status === 'unknown').length, 200)
    assert.equal(result.outcomes.at(-1).status, 'unexecuted')
  }
})

test('a recheck keeps previous successes, reports a fresh conflict and merges a retry by source key', () => {
  const original = ['a', 'b', 'c'].map(key => ({ key, target: 'new:' + key, status: 'ready' }))
  const first = mergeBatchOutcomes(null, original, [
    { key: 'a', status: 'success' }, { key: 'b', status: 'failed' }, { key: 'c', status: 'failed' },
  ])
  const retry = mergeBatchOutcomes(first, [{ ...original[1], status: 'conflict' }, original[2]], [{ key: 'c', status: 'success' }])
  assert.deepEqual(retry.map(row => row.status), ['success', 'skipped', 'success'])
  assert.equal(retry[1].code, 'conflict')
  assert.equal(retry[2].target, 'new:c')
  assert.equal(first[2].status, 'failed')
})

test('TTL checks distinguish missing, persistent and expiring keys, including zero remaining seconds', () => {
  const names = ['a', 'b', 'c']
  const rows = names.map((key, i) => ({ key, ttl: i - 2 }))
  assert.deepEqual(planBatchKeys(rows, names, true).map(r => r.status), ['missing', 'persistent', 'ready'])
  assert.deepEqual(planBatchKeys(rows, names, false).map(r => r.status), ['missing', 'ready', 'ready'])
  for (const bad of [null, [], [...rows].reverse(), [{ key: 'a', ttl: -3 }, ...rows.slice(1)], [{ key: 'a' }, ...rows.slice(1)]]) {
    assert.equal(planBatchKeys(bad, names, true), null)
  }
})
