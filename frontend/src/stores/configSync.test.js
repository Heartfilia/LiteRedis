import assert from 'node:assert/strict'
import test from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { useConnectionsStore } from './connections.js'
import { useSettingsStore } from './settings.js'
import { useWorkspaceStore } from './workspace.js'
import { registerEditorGuard } from '../utils/editSafety.js'
import { resolveConfirmation } from '../utils/confirm.js'

function mockBackend(t, App) {
  setActivePinia(createPinia())
  globalThis.window = { go: { main: { App } } }
  t.after(() => { delete globalThis.window })
}

test('focus refresh uses the reconciled snapshot, detects SSH changes, preserves unsaved editor on disconnect', async t => {
  const snapshot = { id: 'a', name: 'A', db: 2, updated_at: 'v1', ssh: { host: 'jump' } }
  const calls = []
  mockBackend(t, {
    ListConnections: () => [structuredClone(snapshot)],
    SyncConnections: (defaults, versions) => {
      calls.push([defaults, versions])
      return { connections: [structuredClone(snapshot)], disconnected: snapshot.ssh.host === 'jump' ? [] : ['a'] }
    },
  })
  const store = useConnectionsStore()
  const workspace = useWorkspaceStore()
  store.connectedIds.add('a')
  workspace.activeConnID = 'a'
  workspace.currentDB = 4
  workspace.keyValue = { value: 'draft' }
  t.after(registerEditorGuard('draft', () => ({ dirty: true })))
  await store.loadConnections()
  await store.loadConnections(true)
  assert.equal(calls.length, 1)
  assert.equal(store.isConnected('a'), true)
  snapshot.ssh.host = 'new-jump'
  await store.loadConnections(true)
  assert.deepEqual(calls[1], [{ a: 2 }, { a: 'v1' }])
  assert.equal(store.connectedIds.has('a'), false)
  assert.equal(workspace.keyValue.value, 'draft')
  assert.equal(workspace.currentDB, 4)
  assert.match(store.globalToast, /重新连接|reconnect/)
})

test('stale reorder sends original version and leaves group unchanged on failure', async t => {
  let sent
  mockBackend(t, { ReorderConnections: items => {
    sent = items
    return { success: false, message: 'configuration changed or was deleted; reopen before saving' }
  } })
  const store = useConnectionsStore()
  store.connections = [{ id: 'a', name: 'A', group: 'source', updated_at: 'v1' }]
  const result = await store.moveConnection('a', '', 'destination')
  assert.equal(result.success, false)
  assert.equal(sent[0].updated_at, 'v1')
  assert.equal(store.connections[0].group, 'source')
  assert.match(store.globalToast, /重新打开|reopen/)
})

test('focus and save reloads serialize, disconnect once, and never restore old DB on a replacement endpoint', async t => {
  let signalStart, complete
  const started = new Promise(resolve => { signalStart = resolve })
  const sync = new Promise(resolve => { complete = resolve })
  let calls = 0
  mockBackend(t, {
    ListConnections: () => [{ id: 'a', name: 'changed', db: 2, updated_at: 'v2' }],
    SyncConnections: () => { calls++; signalStart(); return sync },
  })
  const store = useConnectionsStore()
  const workspace = useWorkspaceStore()
  store.connectedIds.add('a')
  store.connections = [{ id: 'a', name: 'old', db: 0, updated_at: 'v1' }]
  workspace.activeConnID = 'a'
  workspace.currentDB = 7
  workspace.selectedKey = 'old'
  const pending = workspace._beginRequest('keyValue')
  const first = store.loadConnections(true)
  const second = store.loadConnections()
  await started
  complete({ connections: [{ id: 'a', name: 'changed', db: 2, updated_at: 'v2' }], disconnected: ['a'] })
  await Promise.all([first, second])
  assert.equal(calls, 1)
  assert.equal(workspace._isRequestCurrent(pending), false)
  assert.equal(await workspace.setActiveConn('a', 'changed', 2), false)
  assert.equal(workspace.currentDB, 2)
  assert.equal(workspace.selectedKey, null)
})

test('a saved settings revision advances even when the local port is occupied', async t => {
  mockBackend(t, { SaveSettings: () => ({ success: false, code: 'settings_saved_api_failed' }) })
  const store = useSettingsStore()
  const result = await store.save({ revision: 0, keyScanCount: 70 })
  assert.equal(result.success, false)
  assert.equal(store.revision, 1)
  assert.equal(store.keyScanCount, 70)
})

test('offline endpoint change discards cached DB and selections, retaining the editor until reconnect is confirmed', async t => {
  const old = { id: 'a', name: 'A', host: 'old', db: 0, updated_at: 'v1' }
  const changed = { ...old, host: 'new', updated_at: 'v2' }
  let connects = 0
  mockBackend(t, {
    ListConnections: () => [changed],
    Connect: () => { connects++; return { success: true, init_db: 0 } },
  })
  const store = useConnectionsStore()
  const w = useWorkspaceStore()
  store.connections = [old]
  w.activeConnID = 'a'
  w.currentDB = 7
  w.connStates.a = { currentDB: 7, selectedKey: 'old' }
  w.selectedKeys = ['old']
  w.keyValue = { key: 'old', string_val: 'draft' }
  const pending = w._beginRequest('keyValue')
  t.after(registerEditorGuard('offline-draft', () => ({ dirty: true })))
  await store.loadConnections(true)
  assert.equal(w.activeConfigInvalidated, true)
  assert.equal(w._isRequestCurrent(pending), false)
  assert.equal(w.connStates.a, undefined)
  assert.deepEqual(w.selectedKeys, [])
  assert.equal(w.keyValue.string_val, 'draft')
  const reconnect = store.connect('a')
  resolveConfirmation(false)
  assert.equal((await reconnect).cancelled, true)
  assert.equal(connects, 0)
})

test('offline rename keeps the saved session DB, but a different SSH endpoint invalidates background state', async t => {
  const original = { id: 'a', name: 'first', db: 2, ssh_enabled: true, ssh: { host: 'jump' }, updated_at: 'v1' }
  const latest = { ...original, name: 'second', read_only: true, updated_at: 'v2' }
  mockBackend(t, { ListConnections: () => [structuredClone(latest)] })
  const store = useConnectionsStore()
  const w = useWorkspaceStore()
  store.connections = [original]
  w.activeConnID = 'b'
  w.currentDB = 3
  w.connStates.a = { currentDB: 7 }
  await store.loadConnections(true)
  assert.equal(w.connStates.a.currentDB, 7)
  latest.ssh = { host: 'changed' }
  await store.loadConnections(true)
  assert.equal(w.connStates.a, undefined)
  assert.equal(w.activeConnID, 'b')
  assert.equal(w.currentDB, 3)
})

test('focus reload never replaces the revision attached to an open settings form', async t => {
  let revision = 0
  let sent
  mockBackend(t, {
    GetSettings: () => ({ revision, key_scan_count: 100 + revision }),
    SaveSettings: values => { sent = values; return { success: values.revision === revision } },
  })
  const store = useSettingsStore()
  await store.load()
  const draft = { revision: store.revision, keyScanCount: 555 }
  revision++
  await store.load()
  const result = await store.save(draft)
  assert.equal(sent.revision, 0)
  assert.equal(result.success, false)
  assert.equal(store.revision, 1)
  assert.equal(store.keyScanCount, 101)
})

test('connecting with an obsolete list refreshes without dialing the replacement automatically', async t => {
  const sent = []
  mockBackend(t, {
    Connect: (...args) => { sent.push(args); return { success: false, stale: true } },
    ListConnections: () => [{ id: 'a', name: 'replacement', updated_at: 'v2', db: 1 }],
  })
  const store = useConnectionsStore()
  store.connections = [{ id: 'a', name: 'original', updated_at: 'v1', db: 0 }]
  assert.equal((await store.connect('a')).cancelled, true)
  assert.deepEqual(sent, [['a', 'v1', -1]])
  assert.equal(store.connections[0].name, 'replacement')
  assert.equal(store.isConnecting('a'), false)
  assert.equal(store.isConnected('a'), false)
})

test('a late connect result cannot activate or clear a newer attempt with the same ID', async t => {
  const finish = []
  mockBackend(t, {
    Connect: () => new Promise(resolve => finish.push(resolve)),
    ListConnections: () => [{ id: 'a', db: 1, updated_at: 'v2' }],
    SyncConnections: () => ({ connections: [{ id: 'a', db: 1, updated_at: 'v2' }], disconnected: ['a'] }),
  })
  const store = useConnectionsStore()
  store.connections = [{ id: 'a', db: 0, updated_at: 'v1' }]
  const old = store.connect('a')
  await store.loadConnections(true)
  const fresh = store.connect('a')
  finish[0]({ success: true, init_db: 0 })
  assert.equal((await old).cancelled, true)
  assert.equal(store.isConnected('a'), false)
  assert.equal(store.isConnecting('a'), true)
  finish[1]({ success: true, init_db: 1 })
  assert.equal((await fresh).init_db, 1)
  assert.equal(store.isConnected('a'), true)
  assert.equal(store.isConnecting('a'), false)
})

test('failed DB restoration never exposes a default-DB client to an existing draft', async t => {
  const calls = []
  mockBackend(t, {
    Connect: (...args) => { calls.push(args); return { success: false, message: 'DB unavailable' } },
  })
  const store = useConnectionsStore()
  store.connections = [{ id: 'a', db: 0, updated_at: 'v1' }]
  const w = useWorkspaceStore()
  w.activeConnID = 'a'
  w.currentDB = 7
  w.keyValue = { key: 'old', string_val: 'draft' }
  t.after(registerEditorGuard('working', () => ({ dirty: true })))
  assert.equal((await store.connect('a')).success, false)
  assert.deepEqual(calls, [['a', 'v1', 7]])
  assert.equal(store.isConnected('a'), false)
  assert.equal(store.isConnecting('a'), false)
  assert.equal(w.currentDB, 7)
  assert.equal(w.keyValue.string_val, 'draft')
})

test('background reconnect restores the saved DB before exposing the session', async t => {
  let finish
  const requests = []
  mockBackend(t, {
    Connect: (...args) => { requests.push(args); return new Promise(resolve => { finish = resolve }) },
  })
  const store = useConnectionsStore()
  store.connections = [{ id: 'a', db: 1, updated_at: 'v1' }]
  const w = useWorkspaceStore()
  w.activeConnID = 'b'
  w.currentDB = 2
  w.connStates.a = { currentDB: 5 }
  const result = store.connect('a')
  assert.deepEqual(requests, [['a', 'v1', 5]])
  assert.equal(store.isConnected('a'), false)
  finish({ success: true, init_db: 5 })
  assert.equal((await result).init_db, 5)
  assert.equal(store.isConnected('a'), true)
  assert.equal(w.currentDB, 2)
})
