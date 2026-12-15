import assert from 'node:assert/strict'
import test from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { useConnectionsStore } from './connections.js'
import { useSettingsStore } from './settings.js'
import { useWorkspaceStore } from './workspace.js'
import { registerEditorGuard } from '../utils/editSafety.js'

function mockBackend(t, App) {
  setActivePinia(createPinia())
  globalThis.window = { go: { main: { App } } }
  t.after(() => { delete globalThis.window })
}

test('focus refresh skips first load, detects SSH changes, preserves unsaved editor on disconnect', async t => {
  const snapshot = { id: 'a', name: 'A', db: 2, updated_at: 'v1', ssh: { host: 'jump' } }
  const calls = []
  mockBackend(t, {
    ListConnections: () => [structuredClone(snapshot)],
    SyncConnections: defaults => { calls.push(defaults); return ['a'] },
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
  assert.equal(calls.length, 0)
  snapshot.ssh.host = 'new-jump'
  await store.loadConnections(true)
  assert.deepEqual(calls, [{ a: 2 }])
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
  complete(['a'])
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
