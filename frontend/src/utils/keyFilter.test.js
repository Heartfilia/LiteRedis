import test from 'node:test'
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import { useWorkspaceStore } from '../stores/workspace.js'
import { useSettingsStore } from '../stores/settings.js'
import { inspectLoadedKeys, newKeyFilter, parseKeyFilter, projectKeySession } from './keyFilter.js'

const keys = [
  { name: 'a:z', type: 'list', ttl: 0, count: 0 },
  { name: 'a:x', type: 'list', ttl: -1, bytes: 60, count: 5 },
  { name: 'a:y', type: 'string', ttl: 25, bytes: -1, count: 0 },
  { name: 'a:w', type: 'list', ttl: 20, bytes: 70, count: 3 },
  { name: 'b:v', type: 'none', ttl: -2, bytes: -1, count: -1 },
]
const source = { id: 's', pattern: 'a:*', keys, hasMore: true, cursor: 57 }
const parse = patch => parseKeyFilter({ ...newKeyFilter(), ...patch })
const names = patch => projectKeySession(source, parse(patch).filter, true).keys.map(key => key.name)

test('blank endpoints are unbounded; zero, missing, persistent and expired TTL are distinct', () => {
  assert.equal(parse({}).filter, null)
  assert.deepEqual(names({ ttl: 'range', ttlMax: '0' }), ['a:z'])
  assert.deepEqual(names({ ttl: 'range', ttlMin: '20' }), ['a:y', 'a:w'])
  assert.deepEqual(names({ ttl: 'persistent', ttlMin: 'bad' }), ['a:x'])
  assert.deepEqual(names({ countMax: '0' }), ['a:y'])
  assert.deepEqual(names({ type: 'list', countMin: 3, sizeMin: 70, sizeMax: 70 }), ['a:w'])
  for (const sizeMin of ['-1', '1.2', '2e3', '9007199254740992']) assert.equal(parse({ sizeMin }).error, 'number')
  assert.equal(parse({ countMin: '5', countMax: '4' }).error, 'order')
})

test('sort is numeric, unknowns last either way, and an empty match preserves pagination', () => {
  assert.deepEqual(names({ sort: 'size', desc: true }), ['a:w', 'a:x', 'a:z', 'a:y', 'b:v'])
  assert.deepEqual(names({ sort: 'ttl' }), ['a:z', 'a:w', 'a:y', 'a:x', 'b:v'])
  const view = projectKeySession(source, parse({ type: 'stream' }).filter, false)
  assert.deepEqual(view.treeData, [])
  assert.equal(view.cursor, 57)
  assert.equal(view.hasMore, true)
  assert.equal(source.keys[0].name, 'a:z')
})

function setup(rows = keys) {
  setActivePinia(createPinia())
  const store = useWorkspaceStore()
  store.activeConnID = 'conn'
  store.currentDB = 3
  store.searchSessions = [{ ...source, keys: rows }]
  store.activeSessionId = source.id
  return store
}

for (const mode of ['flat', 'tree']) {
  test(`${mode} selection follows sorted matches, not hidden keys, stale anchors or other tabs`, () => {
    const store = setup()
    useSettingsStore().keyDisplayMode = mode
    store.searchSessions.unshift({ id: 'other', pattern: '*', keys: [{ name: 'hidden', type: 'list' }] })
    store.toggleKeySelection('a:y')
    store.applyKeyFilter(parse({ type: 'list', sort: 'size' }).filter)
    assert.deepEqual(store.selectedKeys, [])
    assert.equal(store.selectionAnchor, null)
    assert.deepEqual(store.visibleLeafKeys(), ['a:x', 'a:w', 'a:z'])
    store.toggleKeysSelection(['a:y', 'hidden'])
    store.selectKeyRangeTo('a:y')
    assert.deepEqual(store.selectedKeys, [])
    store.toggleKeySelection('a:x')
    store.selectKeyRangeTo('a:z')
    assert.deepEqual(store.selectedKeys, ['a:x', 'a:w', 'a:z'])
    store.keepPrevSearch = true
    assert.deepEqual(store.visibleLeafKeys(), ['a:x', 'a:w', 'a:z'])
    store._updateKeyMetadata('a:x', { type: 'string' })
    store.pruneFilteredSelection()
    assert.deepEqual(store.selectedKeys, ['a:w', 'a:z'])
    assert.equal(store.selectionAnchor, null)
  })
}

function mockInspect(t, method) {
  globalThis.window = { go: { main: { App: { InspectLoadedKeys: method } } } }
  t.after(() => { delete globalThis.window })
}
const many = Array.from({ length: 501 }, (_, i) => ({ name: String(i), type: 'list', count: 0 }))
const snapshot = name => ({ name, type: 'list', ttl: -1, bytes: 20, count: 1 })

test('metadata is opt-in, batched over loaded names only, deduplicated across groups and pruned on expiry', async t => {
  const store = setup(many)
  store.keepPrevSearch = true
  store.searchSessions.push({ ...source, id: 's2', keys: [many[0]] })
  const sizes = []
  mockInspect(t, async (conn, db, batch) => {
    assert.equal(conn, 'conn')
    assert.equal(db, 3)
    sizes.push(batch.length)
    return batch.map(name => name === '500' ? { name, type: 'none', ttl: -2 } : snapshot(name))
  })
  store.applyKeyFilter(parse({ sizeMin: '1' }).filter)
  assert.equal(store.visibleLeafKeys().length, 0)
  assert.deepEqual(sizes, [])
  store.applyKeyFilter(parse({ type: 'list' }).filter)
  store.toggleKeySelection('500')
  assert.deepEqual(store.selectedKeys, ['500'])
  assert.ok(await inspectLoadedKeys(store, new AbortController().signal, () => {}))
  assert.deepEqual(sizes, [500, 1])
  assert.equal(store.filteredSessions[0].keys.length, 500)
  assert.equal(store.filteredSessions[1].keys[0].bytes, 20)
  assert.deepEqual(store.selectedKeys, [])
})

test('an incomplete later response cannot publish partial measurements', async t => {
  const store = setup(many)
  mockInspect(t, async (_conn, _db, batch) => batch.length === 500 ? batch.map(snapshot) : [])
  await assert.rejects(inspectLoadedKeys(store, new AbortController().signal, () => {}), /Incomplete/)
  assert.equal(store.searchSessions[0].keys[0].bytes, undefined)
})

for (const reason of ['cancel', 'db', 'connection', 'tab', 'page']) {
  test(`stop metadata batches and discard results on ${reason}`, async t => {
    const store = setup(many)
    const controller = new AbortController()
    let calls = 0
    mockInspect(t, async (_conn, _db, batch) => {
      calls++
      if (reason === 'cancel') controller.abort()
      if (reason === 'db') store.currentDB++
      if (reason === 'connection') store.activeConnID = 'other'
      if (reason === 'tab') store.activeSessionId = null
      if (reason === 'page') store.searchSessions[0] = { ...store.searchSessions[0], loading: true }
      return batch.map(snapshot)
    })
    assert.equal(await inspectLoadedKeys(store, controller.signal, () => {}), false)
    assert.equal(calls, 1)
    assert.equal(store.searchSessions[0].keys[0].bytes, undefined)
  })
}
