import test from 'node:test'
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import { useWorkspaceStore } from './workspace.js'
import { useConnectionsStore } from './connections.js'
import { confirmation, resolveConfirmation } from '../utils/confirm.js'
import { registerEditorGuard } from '../utils/editSafety.js'
import { uncertainWrites } from '../utils/writeSafety.js'
import { setLanguage } from '../i18n/index.js'
import { setImmediate } from 'node:timers/promises'

function setup(t, api) {
  setActivePinia(createPinia())
  const workspace = useWorkspaceStore()
  workspace.activeConnID = 'redis'
  workspace.selectedKey = 'a'
  workspace.selectedKeys = ['a', 'b']
  workspace.searchSessions = [{ keys: [{ name: 'a', ttl: 12 }, { name: 'b', ttl: 5 }] }]
  workspace.keyValue = { key: 'a', ttl: 12 }
  globalThis.window = { go: { main: { App: api } } }
  t.after(() => {
    delete globalThis.window
    uncertainWrites.value = []
    setLanguage('zh')
  })
  return workspace
}

test('Rename pins the original connection, DB and key before draft confirmation', async t => {
  let calls = 0
  const store = setup(t, { RenameKey: () => { calls++ } })
  t.after(registerEditorGuard('rename-test', () => ({ dirty: true })))
  for (const change of [{ currentDB: 2 }, { selectedKey: 'b' }, { activeConnID: 'other' }]) {
    const pending = store.renameCurrentKey('dest')
    assert.ok(confirmation.value)
    Object.assign(store, change)
    resolveConfirmation(true)
    assert.equal((await pending).cancelled, true)
    assert.equal(store._requestTokens.renameKey, undefined)
  }
  assert.equal(calls, 0)
})

test('Rename ignores a second submit and late success after selection changes', async t => {
  let complete
  const calls = []
  const store = setup(t, { RenameKey: (...args) => new Promise(resolve => { calls.push(args); complete = resolve }) })
  const pending = store.renameCurrentKey('dest')
  assert.equal((await store.renameCurrentKey('again')).cancelled, true)
  store.selectedKey = 'b'
  complete({ success: true })
  assert.equal((await pending).stale, true)
  assert.equal(store.selectedKey, 'b')
  assert.deepEqual(calls, [['redis', 'a', 'dest']])
  assert.equal(store._requestTokens.renameKey, undefined)
})

test('Rename preserves loaded pages and latches ambiguous outcomes against retry', async t => {
  let calls = 0
  const store = setup(t, {
    RenameKey: () => { if (++calls > 1) throw new Error('timeout'); return { success: true } },
    GetValue: (_id, key) => ({ key, type: 'string' }),
  })
  store.searchSessions[0].cursor = 37
  assert.equal((await store.renameCurrentKey('dest')).success, true)
  assert.equal(store.selectedKey, 'dest')
  assert.equal(store.searchSessions[0].cursor, 37)
  assert.deepEqual(store.searchSessions[0].keys.map(k => k.name), ['b', 'dest'])
  for (let i = 0; i < 2; i++) assert.equal((await store.renameCurrentKey('again')).code, 'outcome_unknown')
  assert.equal(calls, 2)
  assert.equal(store._requestTokens.renameKey, undefined)
})

test('Single and batch TTL validate before prompting, invoking or changing metadata', async t => {
  let called = false
  const fail = () => { called = true }
  const workspace = setup(t, { SetTTL: fail, BatchSetKeysTTL: fail })
  for (const input of [0, -0.5, 0.5, -2, 1.2, '', { mode: 'at', localTime: '2000-01-01T00:00' }]) {
    assert.equal((await workspace.updateTTL(input)).code, 'invalid_ttl')
    assert.equal((await workspace.batchSetTTLSelected(input)).code, 'invalid_ttl')
  }
  assert.equal(called, false)
  assert.equal(workspace.keyValue.ttl, 12)
  assert.equal(workspace.searchSessions[0].keys[0].ttl, 12)
})

test('hidden selections cannot reach batch writes before the UI watcher prunes them', async t => {
  let calls = 0
  const write = () => { calls++ }
  const store = setup(t, { BatchDeleteKeys: write, BatchSetKeysTTL: write, BatchRenamePrefix: write })
  store.keyFilter = { type: 'list' }
  assert.equal((await store.batchSetTTLSelected(7, store.selectedKeys)).cancelled, true)
  assert.equal((await store.batchDeleteSelected(store.selectedKeys)).cancelled, true)
  assert.equal((await store.batchRenameSelectedPrefix('a', 'c', 'replace', ['a'])).cancelled, true)
  assert.equal(calls, 0)
})

test('Successful TTL updates re-arm the countdown, patch metadata and preserve the value editor', async t => {
  const calls = []
  const workspace = setup(t, {
    SetTTL: (...args) => { calls.push(args); return { success: true } },
    BatchSetKeysTTL: (...args) => { calls.push(args); return { success: true, affected: 2, outcomes: args[1].map(key => ({ key, status: 'success' })) } },
  })
  const original = workspace.keyValue
  await workspace.updateTTL(12)
  assert.equal(workspace.ttlRevision, 1)
  await workspace.batchSetTTLSelected(-1, workspace.selectedKeys)
  assert.deepEqual(calls, [['redis', 'a', 12], ['redis', ['a', 'b'], -1, 0, '']])
  assert.equal(workspace.keyValue, original)
  assert.equal(workspace.keyValue.ttl, -1)
  assert.deepEqual(workspace.searchSessions[0].keys.map(k => k.ttl), [-1, -1])
  assert.deepEqual(workspace.selectedKeys, [])
})

test('Failed or partial TTL writes leave the UI unchanged, including unknown outcomes in English', async t => {
  const api = {
    SetTTL: () => ({ success: false, message: 'Missing key' }),
    BatchSetKeysTTL: () => ({ success: true, affected: 1, failed: 1 }),
  }
  const workspace = setup(t, api)
  assert.equal((await workspace.updateTTL(100)).message, 'Missing key')
  assert.equal((await workspace.batchSetTTLSelected(100, workspace.selectedKeys)).code, 'outcome_unknown')
  assert.equal(uncertainWrites.value[0].key, null)
  setLanguage('en')
  api.SetTTL = () => { throw new Error('timeout') }
  assert.equal((await workspace.updateTTL(100)).code, 'outcome_unknown')
  assert.equal(workspace.keyValue.ttl, 12)
  assert.deepEqual(workspace.searchSessions[0].keys.map(k => k.ttl), [12, 5])
  assert.deepEqual(workspace.selectedKeys, [])
  assert.equal(workspace.ttlRevision, 0)
})

test('A changed single key during draft confirmation cancels the original TTL write', async t => {
  let called = false
  const workspace = setup(t, { SetTTL: () => { called = true } })
  t.after(registerEditorGuard('ttl-test', () => ({ dirty: true })))
  const write = workspace.updateTTL(5)
  assert.ok(confirmation.value)
  workspace.selectedKey = 'b'
  resolveConfirmation(true)
  assert.equal((await write).cancelled, true)
  assert.equal(called, false)
  assert.equal(workspace._requestTokens.setTTL, undefined)
})

test('Date TTL is re-evaluated after production confirmation, never sent as zero', async t => {
  const calls = []
  const workspace = setup(t, {
    BatchSetKeysTTL: (...args) => { calls.push(args); return { success: true, affected: 2, outcomes: args[1].map(key => ({ key, status: 'success' })) } },
  })
  useConnectionsStore().connections = [{ id: 'redis', environment: 'production' }]
  let now = new Date(2032, 1, 29, 10, 0, 0).getTime()
  t.mock.method(Date, 'now', () => now)
  const submit = async (localTime, wait) => {
    const result = workspace.batchSetTTLSelected({ mode: 'at', localTime }, workspace.selectedKeys)
    assert.ok(confirmation.value)
    now += wait
    resolveConfirmation(true, confirmation.value.requiredText)
    return await result
  }
  assert.equal((await submit('2032-02-29T10:00:01', 1000)).code, 'invalid_ttl')
  assert.equal((await submit('2032-02-29T10:01', 4000)).success, true)
  assert.deepEqual(calls, [['redis', ['a', 'b'], 55, 0, '']])
})

test('absolute expiry is recomputed between batches; elapsed time cannot become EXPIRE 0', async t => {
  let now = new Date(2032, 1, 29, 10, 0, 0).getTime()
  t.mock.method(Date, 'now', () => now)
  const calls = []
  const workspace = setup(t, { BatchSetKeysTTL: (_id, keys, seconds) => {
    calls.push([keys.length, seconds])
    now += 5000
    return { success: true, affected: keys.length, outcomes: keys.map(key => ({ key, status: 'success' })) }
  } })
  workspace.selectedKeys = Array.from({ length: 402 }, (_, i) => String(i))
  const result = await workspace.batchSetTTLSelected({ mode: 'at', localTime: '2032-02-29T10:00:09' }, workspace.selectedKeys)
  assert.deepEqual(calls, [[200, 9], [200, 4]])
  assert.equal(result.code, 'invalid_ttl')
  assert.equal(result.affected, 400)
  assert.ok(result.outcomes.slice(400).every(row => row.status === 'unexecuted' && row.code === 'invalid_ttl'))
  assert.deepEqual(uncertainWrites.value, [])
})

for (const action of ['delete', 'ttl']) {
  test(`${action} only updates confirmed rows and retains drafts, retry scope and original operation`, async t => {
    let calls = 0
    const write = () => {
      calls++
      return { success: false, affected: 1, outcomes: [
        { key: 'a', status: 'success' }, { key: 'b', status: 'failed', code: 'permission_denied' },
      ] }
    }
    const ws = setup(t, { BatchDeleteKeys: write, BatchSetKeysTTL: write })
    const cs = useConnectionsStore()
    cs.connections = [{ id: 'redis', updated_at: 'v1' }]
    cs.connectedIds.add('redis')
    const a = ws._newKeyTab('a', true), b = ws._newKeyTab('b', true)
    a.value = ws.keyValue
    b.value = { key: 'b', ttl: 5 }
    let discarded = 0
    t.after(registerEditorGuard(Symbol(), () => ({ dirty: true, discard: () => { discarded++ } }), b.id))
    const run = action === 'delete' ? ws.batchDeleteSelected(ws.selectedKeys) : ws.batchSetTTLSelected(60, ws.selectedKeys)
    await setImmediate()
    assert.ok(confirmation.value)
    resolveConfirmation(true)
    const { retryTicket } = await run
    assert.equal(discarded, 0)
    assert.deepEqual(ws.keyTabs.map(tab => tab.key), action === 'delete' ? ['b'] : ['a', 'b'])
    assert.deepEqual(ws.searchSessions[0].keys.map(row => row.ttl), action === 'delete' ? [5] : [60, 5])
    assert.equal(b.value.ttl, 5)
    assert.equal(ws.canRecheckBatch(retryTicket), true)
    const controls = { retryTicket }
    assert.equal((await ws.batchSetTTLSelected(30, ['b'], controls)).cancelled, true)
    assert.equal((await ws.batchDeleteSelected(['a'], controls)).cancelled, true)
    assert.equal(calls, 1)
    ws.releaseBatchReport(retryTicket)
    assert.equal(ws.canRecheckBatch(retryTicket), false)
  })
}

test('delete and TTL require reviewed keys and block malformed, out-of-selection approvals', async t => {
  let writes = 0
  const write = () => { writes++ }
  const ws = setup(t, { BatchDeleteKeys: write, BatchSetKeysTTL: write })
  for (const keys of [undefined, [], ['b', 'b'], ['c']]) {
    assert.equal((await ws.batchDeleteSelected(keys)).success, false)
    assert.equal((await ws.batchSetTTLSelected(10, keys)).success, false)
  }
  assert.equal(writes, 0)
})
