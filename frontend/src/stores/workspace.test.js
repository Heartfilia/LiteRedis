import assert from 'node:assert/strict'
import test from 'node:test'

import { createPinia, setActivePinia } from 'pinia'

import { useWorkspaceStore } from './workspace.js'
import { registerEditorGuard } from '../utils/editSafety.js'
import { resolveConfirmation } from '../utils/confirm.js'

function setup() {
  setActivePinia(createPinia())
  const store = useWorkspaceStore()
  store.activeConnID = 'conn-1'
  store.currentDB = 0
  return store
}

test('recordRecentKey keeps the newest key first and drops duplicates', () => {
  const store = setup()
  store.recordRecentKey('a')
  store.recordRecentKey('b')
  store.recordRecentKey('a')
  assert.deepEqual(store.recentKeyList, ['a', 'b'])
})

test('recordRecentKey ignores keys that are already favorited', () => {
  const store = setup()
  store.toggleFavorite('a')
  store.recordRecentKey('a')
  store.recordRecentKey('b')
  assert.deepEqual(store.favoriteKeys, ['a'])
  assert.deepEqual(store.recentKeyList, ['b'])
})

test('favoriting a key removes it from the recent list', () => {
  const store = setup()
  store.recordRecentKey('a')
  store.recordRecentKey('b')
  store.toggleFavorite('a')
  assert.deepEqual(store.favoriteKeys, ['a'])
  assert.deepEqual(store.recentKeyList, ['b'])
})

test('unfavoriting lets the key show up in recent again', () => {
  const store = setup()
  store.toggleFavorite('a')
  store.recordRecentKey('a')
  assert.deepEqual(store.recentKeyList, [])
  store.toggleFavorite('a')
  store.recordRecentKey('a')
  assert.deepEqual(store.favoriteKeys, [])
  assert.deepEqual(store.recentKeyList, ['a'])
})

test('favorites and recents are scoped per connection and db', () => {
  const store = setup()
  store.toggleFavorite('a')
  store.recordRecentKey('b')
  store.currentDB = 1
  assert.deepEqual(store.favoriteKeys, [])
  assert.deepEqual(store.recentKeyList, [])
})

test('editor searches are isolated by DB and discarded on endpoint replacement', () => {
  const store = setup()
  store.setEditorSearchState('same:key', 'set', { query: 'first' })
  store.applySelectedDB('conn-1', 1)
  assert.equal(store.getEditorSearchState('same:key', 'set'), null)
  store.setEditorSearchState('same:key', 'set', { query: 'second' })
  store.applySelectedDB('conn-1', 0)
  assert.equal(store.getEditorSearchState('same:key', 'set').query, 'first')
  store.applyConnectionLostState('conn-1', 'changed', true)
  assert.equal(store.getEditorSearchState('same:key', 'set'), null)
})

test('closing the current key preserves the connection and invalidates pending reads', async () => {
  const store = setup()
  store.selectedKey = 'draft'
  store.keyValue = { key: 'draft', type: 'string', string_val: 'original' }
  store.keyValueLoading = true
  const token = store._beginRequest('keyValue', { key: 'draft', requireSelectedKey: true })
  assert.equal(await store.closeCurrentKey(), true)
  assert.equal(store.selectedKey, null)
  assert.equal(store.keyValue, null)
  assert.equal(store.keyValueLoading, false)
  assert.equal(store.activeConnID, 'conn-1')
  assert.equal(store._isRequestCurrent(token), false)
  assert.equal(await store.closeCurrentKey(), false)
})

test('closing the current key respects draft cancellation and saving guards', async () => {
  const store = setup()
  store.selectedKey = 'draft'
  let saving = false
  const unregister = registerEditorGuard(Symbol(), () => ({ dirty: true, saving }))
  try {
    let pending = store.closeCurrentKey()
    resolveConfirmation(false)
    assert.equal(await pending, false)
    assert.equal(store.selectedKey, 'draft')
    saving = true
    pending = store.closeCurrentKey()
    resolveConfirmation(true)
    assert.equal(await pending, false)
    assert.equal(store.selectedKey, 'draft')
  } finally { unregister(); resolveConfirmation(false) }
})

test('DB switch cannot follow the user to a different connection while confirmation is open', async t => {
  const store = setup()
  const requests = []
  globalThis.window = { go: { main: { App: { SelectDB: id => { requests.push(id); return { success: false } } } } } }
  t.after(() => { delete globalThis.window })
  t.after(registerEditorGuard('db-draft', () => ({ dirty: true })))
  const pending = store.switchDB(6)
  store.activeConnID = 'conn-2'
  resolveConfirmation(true)
  assert.equal((await pending).cancelled, true)
  assert.deepEqual(requests, [])
})

test('rejected DB switch releases the guard and leaves the current workspace intact', async t => {
  const store = setup()
  store.selectedKeys = ['one']
  store.selectedKey = 'one'
  globalThis.window = { go: { main: { App: { SelectDB: async () => { throw new Error('bridge error') } } } } }
  t.after(() => { delete globalThis.window })
  assert.equal((await store.switchDB(4)).success, false)
  assert.equal(store._requestTokens.switchDB, undefined)
  assert.deepEqual(store.selectedKeys, ['one'])
  assert.equal(store.selectedKey, 'one')
  assert.equal(store.currentDB, 0)
})

test('a background console SELECT invalidates only that DB snapshot and keeps the foreground selection', async () => {
  const store = setup()
  store.selectedKey = 'keep'
  store.selectedKeys = ['keep']
  store.connStates.other = { currentDB: 3, selectedKey: 'old', keyValue: { key: 'old' }, searchSessions: [{ id: 'old' }] }
  store.applySelectedDB('other', 7)
  assert.equal(store.currentDB, 0)
  assert.equal(store.selectedKey, 'keep')
  assert.deepEqual(store.selectedKeys, ['keep'])
  assert.equal(await store.setActiveConn('other', 'Other', 0), true)
  assert.equal(store.currentDB, 7)
  assert.equal(store.selectedKey, null)
  assert.equal(store.keyValue, null)
  assert.deepEqual(store.searchSessions, [])
})
