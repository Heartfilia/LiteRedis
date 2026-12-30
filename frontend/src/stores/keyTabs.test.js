import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers'
import { createPinia, setActivePinia } from 'pinia'
import { useWorkspaceStore } from './workspace.js'
import { useConnectionsStore } from './connections.js'
import { MAX_KEY_TABS } from './keyTabs.js'
import { registerEditorGuard } from '../utils/editSafety.js'
import { confirmation, resolveConfirmation } from '../utils/confirm.js'

function setup(t, overrides = {}) {
  setActivePinia(createPinia())
  const store = useWorkspaceStore()
  store.activeConnID = 'dev'
  const api = { GetValue: (id, key) => ({ key, type: 'string', string_val: `${id}/${key}` }), ...overrides }
  globalThis.window = { go: { main: { App: api } } }
  t.after(() => { delete globalThis.window })
  return store
}

test('pinned reads finish independently and revisiting a pending tab does not duplicate reads', async t => {
  const pending = []
  const store = setup(t, { GetValue: () => new Promise(resolve => pending.push(resolve)) })
  const first = store.selectKey('a', { pin: true })
  const second = store.selectKey('b', { pin: true })
  await new Promise(resolve => setImmediate(resolve))
  await store.selectKey('a')
  assert.equal(pending.length, 2)
  pending[1]({ key: 'b', ttl: 30 })
  await second
  assert.equal(store.keyValueLoading, true)
  assert.equal(store.keyValue, null)
  pending[0]({ key: 'a' })
  await first
  assert.equal(store.keyValue.key, 'a')
  await store.selectKey('b')
  assert.equal(store.keyValue.key, 'b')
  assert.ok(store.activeKeyTab.expiresAt > Date.now())
  assert.equal(pending.length, 2)
})

test('replacing a preview, closing and reopening the same name rejects stale results and errors', async t => {
  const reads = []
  const store = setup(t, { GetValue: () => new Promise((resolve, reject) => reads.push({ resolve, reject })) })
  const a = store.selectKey('a')
  const b = store.selectKey('b')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(store.keyTabs.length, 1)
  assert.equal(await store.closeCurrentKey(), true)
  const latest = store.selectKey('a')
  await new Promise(resolve => setImmediate(resolve))
  reads[2].resolve({ key: 'a', string_val: 'new' })
  await latest
  reads[0].resolve({ key: 'a', string_val: 'old' })
  reads[1].reject(new Error('connection refused'))
  await Promise.all([a, b])
  assert.equal(store.keyValue.string_val, 'new')
  assert.equal(store.keyValueError, null)
  assert.deepEqual(store._requestTokens, {})
})

test('result location stays with the selected tab and does not replay after a late read', async t => {
  let release
  const store = setup(t, { GetValue: (_, key) => key === 'a' ? new Promise(resolve => { release = resolve }) : { key } })
  const options = { pin: true, valueHit: { key: 'a', type: 'string', kind: 'text' }, isCurrentHit: () => true }
  const pending = store.selectKey('a', options)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(store.valueHit.tabID, store.activeKeyTab.id)
  await store.selectKey('b')
  release({ key: 'a', type: 'string' })
  await pending
  assert.equal(store.valueHit, null)
  await store.selectKey('a')
  assert.equal(store.valueHit, null)
  await store.selectKey('a', options)
  assert.equal(store.valueHit.tabID, store.activeKeyTab.id)
  await store.closeCurrentKey()
  assert.equal(store.valueHit, null)
  await store.selectKey('a', { ...options, isCurrentHit: () => false })
  assert.equal(store.selectedKey, 'b')
})

test('new list hit reads the relevant window once; existing tab and explicit refresh retain normal semantics', async t => {
  const offsets = []
  const store = setup(t, { GetValue: (_, key, cursor, offset) => {
    offsets.push(offset)
    return { key, type: 'list', list_val: ['value'], next_offset: offset + 1 }
  } })
  const options = { valueHit: { key: 'l', type: 'list', kind: 'index', location: '599' }, isCurrentHit: () => true }
  await store.selectKey('l', options)
  assert.equal(store.keyValue.listStart, 580)
  await store.selectKey('l', { ...options, pin: true })
  assert.equal(store.activeKeyTab.pinned, true)
  assert.deepEqual(offsets, [580])
  await store.selectKey('l', { refresh: true })
  assert.deepEqual(offsets, [580, 0])
  assert.equal(store.keyValue.listStart, undefined)
  assert.equal(store.valueHit, null)
})

test('leaving search while a List jump is pending keeps the previous page and clears the spinner', async t => {
  let resolvePage
  const store = setup(t, { GetValue: (_, key, cursor, offset) => offset ? new Promise(resolve => { resolvePage = resolve })
    : { key, type: 'list', list_val: ['first'], next_offset: 1 } })
  await store.selectKey('l')
  const pending = store.selectKey('l', { refresh: true, preserveCurrentValue: true,
    valueHit: { key: 'l', type: 'list', kind: 'index', location: '599' }, isCurrentHit: () => true })
  await new Promise(resolve => setImmediate(resolve))
  store.valueHit = null
  resolvePage({ key: 'l', type: 'list', list_val: ['late'] })
  await pending
  assert.deepEqual(store.keyValue.list_val, ['first'])
  assert.equal(store.keyValueRefreshing, false)
})

test('a failed background read stays on its tab until explicit reload', async t => {
  let fail
  const store = setup(t, { GetValue: (_, key) => key === 'a' && !fail
    ? new Promise((_resolve, reject) => { fail = reject }) : { key } })
  const a = store.selectKey('a', { pin: true })
  await store.selectKey('b')
  fail(new Error('not found'))
  await a
  assert.equal(store.keyValue.key, 'b')
  assert.equal(store.keyValueError, null)
  await store.selectKey('a')
  assert.equal(store.keyValueError, 'not found')
  await store.selectKey('a', { refresh: true })
  assert.equal(store.keyValue.key, 'a')
  assert.equal(store.keyValueError, null)
})

test('a new DB and then a new connection never accept earlier reads for the same key', async t => {
  let finish
  const store = setup(t, { GetValue: (id, key) => !finish
    ? new Promise(resolve => { finish = resolve }) : { key, string_val: id } })
  const first = store.selectKey('a')
  await new Promise(resolve => setImmediate(resolve))
  store.applySelectedDB('dev', 5)
  await store.selectKey('a', { pin: true })
  await store.setActiveConn('prod', 'Prod', 2)
  await store.selectKey('a')
  finish({ key: 'a', string_val: 'stale' })
  await first
  assert.equal(store.keyValue.string_val, 'prod')
  assert.equal(store.activeKeyTab.db, 2)
  await store.setActiveConn('dev', 'Dev')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(store.activeKeyTab.db, 5)
  assert.equal(store.keyValue.string_val, 'dev')
  assert.equal(store.activeKeyTab.pinned, true)
})

test('limit declines new pins without evicting any tab and releases space on close', async t => {
  const store = setup(t)
  const messages = []
  useConnectionsStore().showGlobalToast = message => messages.push(message)
  for (let i = 0; i < MAX_KEY_TABS; i++) await store.selectKey(`k:${i}`, { pin: true })
  const original = store.keyTabs.map(tab => tab.id)
  await store.selectKey('overflow')
  assert.deepEqual(store.keyTabs.map(tab => tab.id), original)
  assert.equal(messages.length, 1)
  await store.closeKeyTabs(original[0])
  await store.selectKey('overflow')
  assert.equal(store.selectedKey, 'overflow')
  assert.equal(store.keyTabs.length, MAX_KEY_TABS)
})

test('rename, delete and closing a search leave only the correct neighboring editor', async t => {
  const store = setup(t, { RenameKey: () => ({ success: true }), DeleteKey: () => ({ success: true }) })
  store.searchSessions = [{ id: 's', keys: [{ name: 'a' }, { name: 'b' }] }]
  await store.selectKey('a', { pin: true })
  await store.selectKey('b')
  await store.renameCurrentKey('c')
  assert.deepEqual(store.keyTabs.map(tab => tab.key), ['a', 'c'])
  assert.equal(store.keyValue.key, 'c')
  await store.closeSession('s')
  assert.equal(store.selectedKey, 'c')
  await store.deleteCurrentKey()
  assert.deepEqual(store.keyTabs.map(tab => tab.key), ['a'])
  assert.equal(store.keyValue.key, 'a')
})

test('a confirmation opened before a configuration change cannot discard a draft', async t => {
  const store = setup(t)
  await store.selectKey('original')
  let dirty = true
  t.after(registerEditorGuard(Symbol(), () => ({ dirty, discard: () => { dirty = false } }), store.activeKeyTab.id))
  const closing = store.closeCurrentKey()
  assert.ok(confirmation.value)
  store.applyConnectionLostState('dev', 'endpoint changed', true)
  resolveConfirmation(true)
  assert.equal(await closing, false)
  assert.equal(dirty, true)
  assert.equal(store.keyValue.key, 'original')
  await store.selectKey('other')
  assert.equal(store.selectedKey, 'original')
})

test('partial prefix rename closes only confirmed successes, keeping skipped tabs and unrelated drafts', async t => {
  const store = setup(t, { BatchRenamePrefix: () => ({ success: true, affected: 1, outcomes: [
    { key: 'a:1', status: 'success' }, { key: 'a:2', status: 'skipped', code: 'conflict' },
  ] }) })
  for (const key of ['a:1', 'a:2', 'other']) await store.selectKey(key, { pin: true })
  const current = store.keyValue
  t.after(registerEditorGuard(Symbol(), () => ({ dirty: true }), store.activeKeyTab.id))
  store.selectedKeys = ['a:1', 'a:2', 'other']
  assert.equal((await store.batchRenameSelectedPrefix('a:', 'b:', 'replace', ['a:1', 'a:2'])).success, true)
  assert.equal(store.keyValue, current)
  assert.deepEqual(store.keyTabs.map(tab => tab.value?.key), ['a:2', 'other'])
  await store.selectKey('a:1')
  assert.equal(store.keyValue.key, 'a:1')
})
