import test from 'node:test'
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import { useWorkspaceStore } from './workspace.js'
import { useConnectionsStore } from './connections.js'
import { newKeyFilter } from '../utils/keyFilter.js'
import { uncertainWrites } from '../utils/writeSafety.js'

function setup(t, api) {
  setActivePinia(createPinia())
  const store = useWorkspaceStore()
  store.activeConnID = 'dev'
  const connections = useConnectionsStore()
  connections.connections = [{ id: 'dev', updated_at: 'v1' }]
  connections.connectedIds.add('dev')
  globalThis.window = { go: { main: { App: { DBSize: () => 42, ...api } } } }
  t.after(() => { delete globalThis.window; uncertainWrites.value = [] })
  return store
}
const row = name => ({ name, ttl: -1, type: 'string' })
const page = (name, cursor = 0) => ({ keys: [row(name)], has_more: !!cursor, next_cursor: cursor })

test('refresh supersedes pending pagination, clears batch selection and takes the new cursor', async t => {
  let finish
  const calls = []
  const store = setup(t, { ScanKeys: (_conn, pattern, _count, cursor) => {
    calls.push([pattern, cursor])
    if (cursor === 12) return new Promise(resolve => { finish = resolve })
    return calls.length === 1 ? page('old', 12) : page('fresh', 34)
  } })
  await store.search('x:*')
  const id = store.activeSessionId
  store.selectionMode = true
  store.toggleKeySelection('old')
  const old = store.loadMoreKeys(id)
  const refreshing = store.refreshKeyList()
  await store.refreshKeyList()
  await refreshing
  finish(page('late', 56))
  await old
  assert.equal(store.activeSessionId, id)
  assert.equal(store.selectionMode, false)
  assert.deepEqual(store.selectedKeys, [])
  assert.equal(store.selectionAnchor, null)
  assert.deepEqual(store.activeSession.keys.map(k => k.name), ['fresh'])
  assert.equal(store.totalKeys, 42)
  await store.loadMoreKeys(id)
  assert.deepEqual(calls, [0, 12, 0, 34].map(cursor => ['x:*', cursor]))
})

test('merged refresh reloads each visible query once in place, preserving exact lookup and history', async t => {
  const calls = []
  const store = setup(t, {
    ScanKeys: (_id, pattern, _count, cursor) => { calls.push([pattern, cursor]); return page('a:1') },
    GetKeyInfo: (_id, key) => { calls.push([key]); return row(key) },
    GetValue: (_id, key) => { calls.push(['value', key]); return { key } },
  })
  await store.search('*')
  store.keepPrevSearch = true
  await store.searchExact('literal?')
  await store.search('a:*')
  store.applyKeyFilter({ ...newKeyFilter(), ttl: 'persistent' })
  const scope = store.keyFilterScope
  const history = [...store.getConnSearchHistory('dev').history]
  calls.length = 0
  await store.refreshKeyList()
  assert.deepEqual(calls, [['literal?'], ['a:*', 0]])
  assert.equal(store.keyFilterScope, scope)
  assert.equal(store.keyFilter.ttl, 'persistent')
  assert.deepEqual(store.getConnSearchHistory('dev').history, history)
})

test('an exact-only cluster never scans or reopens an editor during refresh', async t => {
  const calls = []
  const store = setup(t, {
    ScanKeys: () => { calls.push('scan') },
    GetKeyInfo: (_id, key) => { calls.push('info'); return row(key) },
    GetValue: (_id, key) => { calls.push('value'); return { key } },
  })
  useConnectionsStore().connections[0].is_cluster = true
  store.keepPrevSearch = true
  await store.refreshKeyList()
  await store.searchExact('literal*')
  await store.closeCurrentKey()
  await store.refreshKeyList()
  assert.deepEqual(calls, ['info', 'value', 'info'])
  assert.equal(store.selectedKey, null)
})

test('failed refresh leaves rows and cursor available; late responses cannot replace a new DB', async t => {
  let finish
  const store = setup(t, { ScanKeys: () => page('old', 3) })
  await store.search('*')
  window.go.main.App.ScanKeys = () => { throw new Error('scan denied') }
  await store.refreshKeyList()
  assert.equal(store.activeSession.error, 'scan denied')
  assert.equal(store.activeSession.keys[0].name, 'old')
  assert.equal(store.activeSession.cursor, 3)
  window.go.main.App.ScanKeys = () => new Promise(resolve => { finish = resolve })
  const late = store.refreshKeyList()
  store.applySelectedDB('dev', 2)
  window.go.main.App.ScanKeys = () => page('new DB')
  await store.search('*')
  finish(page('late'))
  await late
  assert.equal(store.activeSession.keys[0].name, 'new DB')
  assert.equal(store._requestTokens.refreshKeys, undefined)
})

test('partial rename refreshes matching keys without retrying or unlocking uncertain writes', async t => {
  let writes = 0
  const store = setup(t, {
    ScanKeys: () => writes ? page('old:b') : { keys: [row('old:a'), row('old:b')] },
    BatchRenamePrefix: () => { writes++; return { success: false, affected: 1, code: 'partial_possible', outcomes: [
      { key: 'old:a', status: 'success' }, { key: 'old:b', status: 'unknown', code: 'partial_possible' },
    ] } },
  })
  await store.search('old:*')
  store.applyKeyFilter({ ...newKeyFilter(), type: 'string' })
  store.selectedKeys = ['old:a', 'old:b']
  const result = await store.batchRenameSelectedPrefix('old:', 'new:', 'replace', ['old:a', 'old:b'])
  assert.equal(result.code, 'partial_possible')
  assert.deepEqual(store.visibleLeafKeys(), ['old:b'])
  assert.equal(store.keyFilter.type, 'string')
  assert.equal(uncertainWrites.value.length, 1)
  await store.refreshKeyList()
  store.selectedKeys = ['old:b']
  assert.equal((await store.batchRenameSelectedPrefix('old:', 'new:', 'replace', ['old:b'])).code, 'outcome_unknown')
  assert.equal(writes, 1)
})
