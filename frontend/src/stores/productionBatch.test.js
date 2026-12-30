import test from 'node:test'
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import { useWorkspaceStore } from './workspace.js'
import { useConnectionsStore } from './connections.js'
import { confirmation, resolveConfirmation } from '../utils/confirm.js'
import { registerEditorGuard } from '../utils/editSafety.js'
import { setImmediate } from 'node:timers/promises'

test('a failed key retains its draft and a retry stays bound to the original failure and target', async t => {
  setActivePinia(createPinia())
  const workspace = useWorkspaceStore()
  const connections = useConnectionsStore()
  connections.connections = [{ id: 'dev', updated_at: 'one' }]
  connections.connectedIds.add('dev')
  workspace.activeConnID = 'dev'
  workspace.selectedKeys = ['a:ok', 'a:failed']
  const calls = []
  globalThis.window = { go: { main: { App: {
    GetValue: (_id, key) => ({ key, type: 'string' }),
    BatchRenamePrefix: (_id, keys) => {
      calls.push(keys)
      return { success: false, affected: 1, code: 'permission_denied', outcomes: [
        { key: 'a:ok', status: 'success' }, { key: 'a:failed', status: 'failed', code: 'permission_denied' },
      ] }
    },
  } } } }
  t.after(() => { delete globalThis.window; resolveConfirmation(false) })
  await workspace.selectKey('a:failed', { pin: true })
  let dirty = true
  t.after(registerEditorGuard(Symbol(), () => ({ dirty, discard: () => { dirty = false } }), workspace.activeKeyTab.id))
  const run = workspace.batchRenameSelectedPrefix('a:', 'b:', 'replace', workspace.selectedKeys)
  await setImmediate()
  assert.ok(confirmation.value)
  resolveConfirmation(true)
  const { retryTicket } = await run
  assert.equal(dirty, true)
  assert.equal(workspace.activeKeyTab.key, 'a:failed')
  assert.equal(workspace.canRecheckBatch(retryTicket), true)
  const retry = (key, dest) => workspace.batchRenameSelectedPrefix('a:', dest, 'replace', [key], { retryTicket })
  assert.equal((await retry('a:ok', 'b:')).cancelled, true)
  assert.equal((await retry('a:failed', 'other:')).cancelled, true)
  connections.connections[0].updated_at = 'two'
  assert.equal((await retry('a:failed', 'b:')).cancelled, true)
  workspace.releaseBatchReport(retryTicket)
  assert.equal(workspace._batchRetry, null)
  assert.deepEqual(calls, [['a:ok', 'a:failed']])
})

test('prefix writes reject missing, duplicate and out-of-selection approvals', async t => {
  setActivePinia(createPinia())
  const store = useWorkspaceStore()
  store.activeConnID = 'dev'
  store.selectedKeys = ['old:a', 'old:b', 'something:else']
  let writes = 0
  globalThis.window = { go: { main: { App: { BatchRenamePrefix: () => { writes++ } } } } }
  t.after(() => { delete globalThis.window })
  for (const reviewed of [undefined, [], ['old:a', 'old:a'], ['old:x'], ['something:else']]) {
    const result = await store.batchRenameSelectedPrefix('old:', 'new:', 'replace', reviewed)
    assert.equal(result.success, false)
  }
  assert.equal(writes, 0)
})

for (const [method, args] of [['batchDeleteSelected', [['a:1']]], ['batchSetTTLSelected', [10, ['a:1']]], ['batchRenameSelectedPrefix', ['a:', 'b:', 'replace', ['a:1']]]]) {
  test(`${method} rejects changed DB or selection during production confirmation`, async () => {
    setActivePinia(createPinia())
    const workspace = useWorkspaceStore()
    const connections = useConnectionsStore()
    connections.connections = [{ id: 'p', name: 'Production', environment: 'production' }]
    workspace.activeConnID = 'p'
    workspace.currentDB = 4
    workspace.selectedKeys = ['a:1']
    let calls = 0
    globalThis.window = { go: { main: { App: new Proxy({}, { get: () => async () => { calls++; return { success: true } } }) } } }
    const result = workspace[method](...args)
    assert.ok(confirmation.value)
    workspace.currentDB = 5
    resolveConfirmation(true, confirmation.value.requiredText)
    assert.equal((await result).cancelled, true)
    assert.equal(calls, 0)
    delete globalThis.window
  })
}
