import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lRemoveAtChecked, rPush } from '../api/wails.js'
import { uncertainWrites, acknowledgeWrite } from './writeSafety.js'

test('checked removal targets the original DB, key and index; response loss blocks further writes to that key', async () => {
  const calls = []
  globalThis.window = { go: { main: { App: {
    LRemoveAtChecked: async (...args) => { calls.push(args); throw new Error('EOF') },
    RPush: async (...args) => { calls.push(args); return { success: true } },
  } } } }
  const args = ['test', 4, 'list', 2, 'A']
  assert.equal((await lRemoveAtChecked(...args)).code, 'outcome_unknown')
  assert.equal((await lRemoveAtChecked(...args)).code, 'outcome_unknown')
  assert.equal((await rPush('test', 'list', 'B')).code, 'outcome_unknown')
  assert.equal((await rPush('test', 'other', 'B')).success, true)
  assert.deepEqual(calls, [args, ['test', 'other', 'B']])
  acknowledgeWrite(uncertainWrites.value[0].scope)
})
