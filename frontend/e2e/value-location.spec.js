import { test, expect } from '@playwright/test'
import { installWailsMock } from './wails-mock.js'
import { valueAnchor } from '../src/utils/valueLocation.js'

async function setup(page, type, data, { kind, identity, value, match, location = '', offset = 1, readOnly = false, additional = [], count = additional.length + 1 }) {
  await installWailsMock(page)
  await page.goto('/')
  const key = 'demo:' + type
  const anchor = valueAnchor(identity, value)
  await page.evaluate(({ type, key, data, hit }) => {
    window.reads = []
    window.searchCount = 0
    window.memberWrites = []
    window.streamCursors = []
    window.go.main.App = new Proxy(window.go.main.App, { get(target, op) {
      return async (...args) => {
        if (op === 'ScanKeys') return { keys: [{ name: key, type, ttl: -1 }] }
        if (op === 'SearchLoadedValues') {
          window.searchCount++
          return { read_bytes: 4096, delay_ms: 150, rows: [hit] }
        }
        if (op === 'GetValue') {
          const start = args[3]
          window.reads.push(start)
          if (type === 'stream') {
            window.streamCursors.push(args[5])
            if (args[5] && window.olderStreamPage) return { key, type, ttl: -1, ...window.olderStreamPage }
          }
          if (start === window.delayOffset) await new Promise(resolve => { window.resumePage = resolve })
          const page = type === 'list' ? {
            list_val: data.list_val.slice(start, start + 20), next_offset: start + 20,
            has_more: start + 20 < data.list_val.length, total_count: data.list_val.length,
          } : data
          return { key, type, ttl: -1, edit_token: 'seed', ...page }
        }
        if (op === 'SearchValue') return { key, type, list_val: ['other'], has_more: false }
        if (['HSetChecked', 'LSet', 'RenameSetMember', 'RenameZSetMember', 'ZAdd', 'SAdd'].includes(op)) {
          window.memberWrites.push([op, ...args])
          return { success: false, code: window.memberFailure || 'conflict' }
        }
        return target[op](...args)
      }
    } })
  }, { key, type, data, hit: { key, type, kind, match, anchor, location, offset, state: 'match', match_count: count, additional } })
  await page.locator('.conn-item .conn-main').first().click()
  await expect(page.locator('.tree-scroll .node-row').first()).toBeVisible()
  await page.evaluate(async readOnly => {
    const { useConnectionsStore } = await import('/src/stores/connections.js')
    Object.assign(useConnectionsStore().connections[0], { read_only: readOnly, environment: 'staging' })
  }, readOnly)
  await page.locator('.value-search-toggle').click()
  await page.locator('.value-search .query input').fill(match)
  await page.locator('.value-search .start').click()
  const result = page.locator('.value-search .hit')
  await expect(result).toBeVisible()
  return result
}

const active = page => page.locator('.editor-body:visible')
const reads = page => page.evaluate(() => window.reads)

const memberRaw = '{"users":[{"city":"🙂上海市"},{"city.name":"上海外滩"}],"id":9223372036854775807}'
const memberOffset = index => [...memberRaw.slice(0, index)].length + 1
function memberMatch(kind, identity, value, location, readOnly = false) {
  const anchor = valueAnchor(identity, value)
  return { kind, identity, value, location, readOnly, match: '上海', offset: memberOffset(memberRaw.indexOf('上海')),
    additional: [{ kind, anchor, location, match: '上海', offset: memberOffset(memberRaw.lastIndexOf('上海')) }] }
}

for (const [type, data, kind, identity, value, location] of [
  ['hash', { hash_val: { profile: memberRaw } }, 'value', 'profile', memberRaw, 'profile'],
  ['list', { list_val: ['other', memberRaw] }, 'index', '1', memberRaw, '1'],
  ['set', { set_val: ['other', memberRaw] }, 'member', memberRaw, '✓', ''],
  ['zset', { zset_val: [{ member: 'other', score: 42 }, { member: memberRaw, score: 42 }] }, 'member', memberRaw, '42', '42'],
  ['stream', { stream_val: [{ id: '5-1', fields: { 'payload / copy': memberRaw } }] }, 'stream_value', '5-1 / payload / copy', memberRaw, '5-1 / payload / copy'],
]) {
  test(`member JSON: ${type} opens a read-only tree with local navigation, raw text and path copy`, async ({ page }) => {
    const hit = await setup(page, type, data, memberMatch(kind, identity, value, location, type === 'set'))
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.memberCopied = text } } }))
    await hit.click()
    const trigger = active(page).getByRole('button', { name: '查看 JSON' })
    await trigger.click()
    const modal = page.locator('.member-preview')
    await expect(modal.locator('.expand-title')).toContainText('JSON 只读预览')
    await expect(modal.locator('.btn-save-modal, textarea')).toHaveCount(0)
    await expect(modal.locator('.btn-close-modal')).toBeFocused()
    await expect(modal.locator('.json-tree .value-hit mark')).toHaveText('上海')
    await expect(modal.locator('.copy-path code')).toHaveText('$.users[0].city')
    await expect(modal.locator('.json-tree')).toContainText('9223372036854775807')
    await modal.locator('[data-vkey="/users"]').click()
    await expect(modal.locator('.json-tree mark')).toHaveCount(0)
    await modal.getByText('重新定位').click()
    await expect(modal.locator('.json-tree mark')).toBeInViewport()
    await modal.getByLabel('下一处').click()
    await expect(modal.locator('.copy-path code')).toHaveText('$.users[1]["city.name"]')
    await expect(modal.locator('.json-tree .value-hit mark')).toBeInViewport()
    await expect(page.locator('.value-search .steps')).toContainText('2 / 2')
    await modal.locator('.copy-path').click()
    expect(await page.evaluate(() => window.memberCopied)).toBe('$.users[1]["city.name"]')
    await modal.locator('.btn-copy-modal').click()
    expect(await page.evaluate(() => window.memberCopied)).toBe(memberRaw)
    await modal.getByRole('button', { name: '文本', exact: true }).click()
    await expect(modal.locator('.member-raw')).toHaveText(memberRaw)
    await expect(modal.locator('.member-raw mark')).toHaveText('上海')
    await modal.getByRole('button', { name: '树形', exact: true }).click()
    await modal.getByRole('searchbox').fill('id')
    await expect(modal.locator('.value-location.treeFilter')).toBeVisible()
    await modal.getByLabel('上一处').click()
    await expect(modal.getByRole('searchbox')).toHaveValue('id')
    await modal.getByRole('searchbox').press('Escape')
    await expect(modal.locator('.copy-path code')).toHaveText('$.users[0].city')
    await modal.locator('.btn-close-modal').click()
    await expect(modal).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await expect(active(page).locator('.value-hit mark')).toHaveText('上海')
    await expect(page.locator('.key-tab.dirty')).toHaveCount(0)
    expect(await page.evaluate(() => [window.memberWrites, window.searchCount, window.reads])).toEqual([[], 1, [0]])
  })
}

test('Stream JSON: identical values in two messages and sibling fields keep independent match positions', async ({ page }) => {
  const data = { stream_val: [
    { id: '2-0', fields: { body: memberRaw, note: 'other' } },
    { id: '1-0', fields: { body: memberRaw, 'payload / copy': memberRaw } },
  ] }
  const locations = ['1-0 / body', '1-0 / payload / copy', '2-0 / body']
  const first = memberMatch('stream_value', locations[0], memberRaw, locations[0], true)
  for (const location of locations.slice(1)) {
    const pair = memberMatch('stream_value', location, memberRaw, location)
    first.additional.push({ kind: pair.kind, location, anchor: valueAnchor(location, memberRaw), match: pair.match, offset: pair.offset }, ...pair.additional)
  }
  const result = await setup(page, 'stream', data, first)
  await result.click()
  const editor = active(page), modal = page.locator('.member-preview')
  for (const [i, location] of locations.entries()) {
    if (i) await editor.getByLabel('下一处').click()
    await expect(editor.locator('.value-hit .entry-id')).toHaveText(location.slice(0, 3))
    await expect(editor.locator('.field-pair:has(mark) .field-key')).toHaveText(location.slice(6))
    await editor.getByText('查看 JSON').click()
    await expect(modal.locator('.expand-title')).toContainText(location)
    await expect(modal.locator('.match-nav')).toContainText('本字段')
    await expect(modal.locator('.steps')).toContainText('1 / 2')
    await expect(modal.getByLabel('上一处')).toBeDisabled()
    await modal.getByLabel('下一处').click()
    await expect(modal.getByLabel('下一处')).toBeDisabled()
    await expect(modal.locator('.copy-path code')).toHaveText('$.users[1]["city.name"]')
    await expect(page.locator('.value-search .steps')).toContainText(`${(i + 1) * 2} / 6`)
    await page.keyboard.press('Escape')
    await expect(modal).toHaveCount(0)
  }
  expect(await page.evaluate(() => [window.memberWrites, window.searchCount, window.streamCursors])).toEqual([[], 1, ['']])
})

test('Stream JSON: a missing older message is located only after an explicit load, using the existing cursor', async ({ page }) => {
  const location = '1-0 / body'
  const result = await setup(page, 'stream', {
    stream_val: [{ id: '2-0', fields: { body: memberRaw } }], has_more: true, next_stream_id: '2-0', total_count: 2,
  }, memberMatch('stream_value', location, memberRaw, location))
  await page.evaluate(raw => {
    window.olderStreamPage = { stream_val: [{ id: '1-0', fields: { body: raw } }], has_more: false, total_count: 2 }
  }, memberRaw)
  await result.click()
  const editor = active(page)
  await expect(editor.locator('.value-location.streamPage')).toContainText('加载更多')
  await editor.getByLabel('下一处').click()
  await expect(editor.locator('.view-member-json, .value-hit')).toHaveCount(0)
  expect(await page.evaluate(() => window.streamCursors)).toEqual([''])
  await editor.getByRole('button', { name: '加载更多' }).click()
  await expect(editor.locator('.value-hit .entry-id')).toHaveText('1-0')
  await editor.getByText('查看 JSON').click()
  const modal = page.locator('.member-preview')
  await expect(modal.locator('.copy-path code')).toHaveText('$.users[1]["city.name"]')
  await expect(modal.locator('.steps')).toContainText('2 / 2')
  expect(await page.evaluate(() => [window.searchCount, window.streamCursors])).toEqual([1, ['', '2-0']])
  await page.evaluate(async () => {
    const { useWorkspaceStore } = await import('/src/stores/workspace.js')
    useWorkspaceStore().activeConfigInvalidated = true
  })
  await expect(modal).toHaveCount(0)
  await expect(editor.locator('.view-member-json')).toHaveCount(0)
})

test('Stream JSON: a field name, a stale field value and plain text do not open the preview', async ({ page }) => {
  const data = { stream_val: [{ id: '2-0', fields: { 上海: memberRaw, body: memberRaw + ' ', plain: '上海' } }], has_more: true, next_stream_id: '2-0' }
  const result = await setup(page, 'stream', data, {
    kind: 'stream_field', location: '2-0', identity: '2-0 / 上海', value: memberRaw, match: '上海',
    additional: [
      { kind: 'stream_value', location: '2-0 / body', anchor: valueAnchor('2-0 / body', memberRaw), offset: memberOffset(memberRaw.indexOf('上海')), match: '上海' },
      { kind: 'stream_value', location: '2-0 / plain', anchor: valueAnchor('2-0 / plain', '上海'), offset: 1, match: '上海' },
    ],
  })
  await result.click()
  const editor = active(page)
  await expect(editor.locator('.field-key mark')).toHaveText('上海')
  await expect(editor.locator('.view-member-json')).toHaveCount(0)
  await editor.getByLabel('下一处').click()
  await expect(editor.locator('.value-location.changed')).toBeVisible()
  await expect(editor.locator('.view-member-json, .value-hit')).toHaveCount(0)
  await editor.getByLabel('下一处').click()
  await expect(editor.locator('.field-pair:has(mark) .field-key')).toHaveText('plain')
  await expect(editor.locator('.view-member-json')).toHaveCount(0)
  expect(await reads(page)).toEqual([0])
})

test('member JSON: duplicates in a List window retain absolute indices and independent cursors', async ({ page }) => {
  const list_val = Array(600).fill('abc')
  list_val[580] = list_val[599] = memberRaw
  const first = memberMatch('index', '580', memberRaw, '580')
  const second = memberMatch('index', '599', memberRaw, '599')
  first.additional.push({ kind: 'index', location: '599', offset: second.offset, match: '上海', anchor: valueAnchor('599', memberRaw) }, ...second.additional)
  const hit = await setup(page, 'list', { list_val }, first)
  await hit.click()
  const editor = active(page), modal = page.locator('.member-preview')
  await editor.getByLabel('下一处').click()
  await editor.getByLabel('下一处').click()
  await expect(editor.locator('.value-hit .idx-badge')).toHaveText('600')
  await editor.getByText('查看 JSON').click()
  await expect(modal.locator('.expand-title')).toContainText('列表下标 · 599')
  await expect(modal.locator('.steps')).toContainText('1 / 2')
  await expect(modal.getByLabel('上一处')).toBeDisabled()
  await modal.getByLabel('下一处').click()
  await expect(modal.getByLabel('下一处')).toBeDisabled()
  await expect(page.locator('.value-search .steps')).toContainText('4 / 4')
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  await expect(editor.locator('.value-hit .idx-badge')).toHaveText('600')
  await expect(editor.locator('.btn-add')).toBeDisabled()
  expect(await reads(page)).toEqual([580])
})

test('member JSON: Hash name matches and other fields stay outside the current value preview', async ({ page }) => {
  const one = memberMatch('value', '上海', memberRaw, '上海')
  const data = { hash_val: { '上海': memberRaw, other: memberRaw } }
  const hit = await setup(page, 'hash', data, { kind: 'field', match: '上海', identity: '上海', value: memberRaw,
    additional: [{ kind: 'value', location: '上海', anchor: valueAnchor('上海', memberRaw), match: '上海', offset: one.offset },
      ...one.additional, { kind: 'value', location: 'other', anchor: valueAnchor('other', memberRaw), match: '上海', offset: one.offset }] })
  await hit.click()
  const editor = active(page)
  await expect(editor.locator('.field-cell mark')).toHaveText('上海')
  await expect(editor.locator('.view-member-json')).toHaveCount(0)
  await editor.getByLabel('下一处').click()
  await editor.getByText('查看 JSON').click()
  const modal = page.locator('.member-preview')
  await expect(modal.locator('.steps')).toContainText('1 / 2')
  await modal.getByLabel('下一处').click()
  await expect(modal.getByLabel('下一处')).toBeDisabled()
  await expect(page.locator('.value-search .steps')).toContainText('3 / 4')
  await page.evaluate(async () => {
    const { useWorkspaceStore } = await import('/src/stores/workspace.js')
    useWorkspaceStore().valueHit = null
  })
  await expect(modal).toHaveCount(0)
  expect(await reads(page)).toEqual([0])
})

test('member JSON: Hash preview leaves the original editor, conflict guard and unknown-outcome latch intact', async ({ page }) => {
  const hit = await setup(page, 'hash', { hash_val: { profile: memberRaw } }, memberMatch('value', 'profile', memberRaw, 'profile'))
  await hit.click()
  const editor = active(page)
  await editor.getByText('查看 JSON').click()
  await page.locator('.member-preview .btn-close-modal').click()
  await expect(page.locator('.member-preview')).toHaveCount(0)
  await editor.locator('.value-hit').getByText('编辑').click()
  const modal = page.locator('.expand-modal')
  await expect(modal.locator('textarea')).toHaveValue(memberRaw)
  await modal.locator('textarea').fill('new draft')
  await modal.locator('.btn-save-modal').click()
  await expect(modal.getByText('查看冲突对比')).toBeVisible()
  await expect(modal.locator('textarea')).toHaveValue('new draft')
  await expect(editor.locator('.view-member-json')).toHaveCount(0)
  expect(await page.evaluate(() => window.memberWrites[0].slice(2))).toEqual([0, 'demo:hash', 'profile', 'new draft', memberRaw, true])
  await page.evaluate(() => { window.memberFailure = 'outcome_unknown' })
  await modal.locator('.btn-save-modal').click()
  await expect(modal.locator('.btn-save-modal')).toBeDisabled()
  await expect(modal.locator('textarea')).toHaveValue('new draft')
  expect(await page.evaluate(() => window.memberWrites.length)).toBe(2)
})

test('member JSON: a partial escape opens the original member and never shows a guessed JSONPath', async ({ page }) => {
  const value = String.raw`[{"a":"\u4e0a"}]`
  const hit = await setup(page, 'set', { set_val: [value] }, {
    kind: 'member', identity: value, value: '✓', match: '4e0a', offset: value.indexOf('4e0a') + 1,
  })
  await page.evaluate(async () => {
    const { setLanguage } = await import('/src/i18n/index.js')
    const { useSettingsStore } = await import('/src/stores/settings.js')
    setLanguage('en')
    useSettingsStore().setTheme('dark')
  })
  await hit.click()
  await active(page).getByRole('button', { name: 'View JSON' }).click()
  const modal = page.locator('.member-preview')
  await expect(modal.locator('.member-raw mark')).toHaveText('4e0a')
  await modal.getByRole('button', { name: 'Tree', exact: true }).click()
  await expect(modal.locator('.value-location.tree')).toBeVisible()
  // A partial escape has no unambiguous tree selection. Only the root opens.
  await expect(modal.locator('[data-vkey="/0/a"]')).toHaveCount(0)
  await modal.locator('[data-vkey="/0"]').click()
  await expect(modal.locator('.json-tree')).toContainText('上')
  await expect(modal.locator('.json-tree mark, .copy-path')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  expect(await reads(page)).toEqual([0])
})

test('member JSON: score matches, replaced and invalid payloads have no preview action', async ({ page }) => {
  const changed = memberRaw.replace('外滩', '人民广场')
  const invalid = '{"x":42,"x":42}'
  const hit = await setup(page, 'zset', { zset_val: [{ member: memberRaw, score: 42 }, { member: changed, score: 2 }, { member: invalid, score: 3 }] }, {
    kind: 'score', identity: memberRaw, value: '42', match: '42', location: memberRaw,
    additional: [
      { kind: 'member', anchor: valueAnchor('{"id":42}', '2'), location: '2', offset: 7, match: '42' },
      { kind: 'member', anchor: valueAnchor(invalid, '3'), location: '3', offset: 6, match: '42' },
    ],
  })
  await hit.click()
  const editor = active(page)
  await expect(editor.locator('.score-cell mark')).toHaveText('42')
  await expect(editor.locator('.view-member-json')).toHaveCount(0)
  await editor.getByLabel('下一处').click()
  await expect(editor.locator('.value-location.changed')).toBeVisible()
  await expect(editor.locator('.view-member-json')).toHaveCount(0)
  await editor.getByLabel('下一处').click()
  await expect(editor.locator('.member-cell mark')).toHaveText('42')
  await expect(editor.locator('.view-member-json')).toHaveCount(0)
  expect(await reads(page)).toEqual([0])
})

test('switching String excerpts works before opening, then updates both panels without rereading', async ({ page }) => {
  const value = '🙂AB.ab.AB'
  const anchor = valueAnchor('', value)
  const result = await setup(page, 'string', { string_val: value }, {
    identity: '', kind: 'text', value, match: 'AB', offset: 2, readOnly: true,
    additional: [
      { kind: 'text', anchor, match: 'ab', offset: 5, before: '🙂AB.', after: '.AB' },
      { kind: 'text', anchor, match: 'AB', offset: 8, before: '🙂AB.ab.' },
    ],
  })
  const middle = page.locator('.value-search'), right = active(page)
  await expect(middle.locator('.occurrence-total')).toContainText('1 个 Key · 共 3 处匹配')
  await expect(middle.locator('.match-nav')).toContainText('命中 3 处')
  await expect(middle.getByLabel('上一处')).toBeDisabled()
  await middle.getByLabel('下一处').click()
  await expect(result.locator('mark')).toHaveText('ab')
  await expect(result.locator('.location')).toHaveText('字符位置 5')
  expect(await reads(page)).toEqual([])
  await result.dblclick()
  await expect(right.locator('.text-highlight mark')).toHaveText('ab')
  await expect(right.locator('.steps')).toContainText('2 / 3')
  await right.getByLabel('下一处').click()
  await expect(middle.locator('.steps')).toContainText('3 / 3')
  await expect(right.getByLabel('下一处')).toBeDisabled()
  await expect(right.locator('.text-highlight mark')).toHaveText('AB')
  await expect(right.locator('.position')).toContainText('字符位置 8')
  await middle.getByLabel('上一处').click()
  await expect(right.locator('.text-highlight mark')).toHaveText('ab')
  await expect(right.locator('textarea')).toHaveValue(value)
  await expect(page.locator('.key-tab.preview, .key-tab.dirty')).toHaveCount(0)
  expect(await reads(page)).toEqual([0])
  expect(await page.evaluate(() => window.searchCount)).toBe(1)
  await middle.locator('.query input').fill('new')
  await expect(page.locator('.match-nav, .value-location, .text-highlight')).toHaveCount(0)
})

test('a hash switches between the field name, its value and another field with the same value', async ({ page }) => {
  const result = await setup(page, 'hash', { hash_val: { city: 'city', home: 'city' } }, {
    identity: 'city', value: 'city', kind: 'field', match: 'city',
    additional: ['city', 'home'].map(location => ({ kind: 'value', location, offset: 1, match: 'city', anchor: valueAnchor(location, 'city') })),
  })
  await result.click()
  const editor = active(page)
  await expect(editor.locator('.field-cell mark')).toHaveText('city')
  await editor.getByLabel('下一处').click()
  await expect(editor.locator('.field-cell mark')).toHaveCount(0)
  await expect(editor.locator('.value-cell mark')).toHaveText('city')
  await expect(editor.locator('.value-hit .field-cell')).toHaveText('city')
  await page.locator('.value-search').getByLabel('下一处').click()
  await expect(editor.locator('.value-hit .field-cell')).toHaveText('home')
  await expect(result.locator('.location')).toHaveText('字段值 · home')
  expect(await reads(page)).toEqual([0])
})

test('switching a List occurrence respects page boundaries and ignores an outdated page jump', async ({ page }) => {
  const list_val = Array.from({ length: 600 }, (_, i) => `item ${i}`)
  list_val[0] = list_val[2] = list_val[599] = 'duplicate'
  const result = await setup(page, 'list', { list_val }, {
    identity: '0', location: '0', value: 'duplicate', kind: 'index', match: 'duplicate',
    additional: ['2', '599'].map(location => ({ kind: 'index', location, offset: 1, match: 'duplicate', anchor: valueAnchor(location, 'duplicate') })),
  })
  await result.click()
  const editor = active(page), middle = page.locator('.value-search')
  await expect(editor.locator('.value-hit .idx-badge')).toHaveText('1')
  await editor.getByLabel('下一处').click()
  await expect(editor.locator('.value-hit .idx-badge')).toHaveText('3')
  await editor.getByLabel('下一处').click()
  await expect(editor.locator('.value-location.offPage')).toContainText('599')
  await expect(editor.locator('.value-hit')).toHaveCount(0)
  expect(await reads(page)).toEqual([0])
  await page.evaluate(() => { window.delayOffset = 580 })
  await editor.getByText('查看命中页').click()
  await expect.poll(() => reads(page)).toEqual([0, 580])
  await middle.getByLabel('上一处').click()
  await page.evaluate(() => { window.delayOffset = -1; window.resumePage() })
  await expect(editor.locator('.value-hit .idx-badge')).toHaveText('3')
  await middle.getByLabel('下一处').click()
  await editor.getByText('查看命中页').click()
  await expect(editor.locator('.value-hit .idx-badge')).toHaveText('600')
  await expect(editor.locator('.steps')).toContainText('3 / 3')
  expect(await reads(page)).toEqual([0, 580, 580])
  expect(await page.evaluate(() => window.searchCount)).toBe(1)
})

test('browsing matches keeps the existing draft, including when the result is capped', async ({ page }) => {
  const value = 'x'.repeat(100), anchor = valueAnchor('', value)
  const result = await setup(page, 'string', { string_val: value }, {
    kind: 'text', identity: '', value, match: 'x', count: 100,
    additional: Array.from({ length: 19 }, (_, i) => ({ kind: 'text', anchor, match: 'x', offset: i + 2, before: '<img src=x>' })),
  })
  const middle = page.locator('.value-search')
  await expect(middle.locator('.match-count')).toContainText('命中 100 处 · 仅展示前 20 处')
  await result.click()
  const editor = active(page)
  await editor.locator('textarea').fill('local draft')
  await editor.getByLabel('下一处').click()
  await expect(editor.locator('.value-location.draft')).toContainText('字符位置 2')
  await expect(editor.locator('.value-location.draft code')).toHaveText('<img src=x>x')
  await expect(page.locator('.value-location img, .value-search img, .text-highlight')).toHaveCount(0)
  await expect(editor.locator('textarea')).toHaveValue('local draft')
  await expect(page.locator('.key-tab.dirty')).toHaveCount(1)
  await expect(middle.locator('.steps')).toContainText('2 / 20')
  expect(await reads(page)).toEqual([0])
})

test('a size cap with one retained match explains the limit without unusable controls', async ({ page }) => {
  const result = await setup(page, 'string', { string_val: 'abcabc' }, {
    kind: 'text', identity: '', value: 'abcabc', match: 'abc', count: 2,
  })
  await page.evaluate(async () => {
    const { setLanguage } = await import('/src/i18n/index.js')
    const { useSettingsStore } = await import('/src/stores/settings.js')
    setLanguage('en')
    useSettingsStore().setTheme('dark')
    document.querySelector('.key-tree-panel').style.width = '250px'
  })
  const middle = page.locator('.value-search')
  await expect(middle.locator('.match-count')).toContainText('2 matches · First 1 shown')
  await expect(middle.locator('.steps')).toHaveCount(0)
  expect(await middle.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await result.click()
  await expect(active(page).locator('.text-highlight mark')).toHaveText('abc')
})

test('locates a multiline string without changing editor selection, content or focus', async ({ page }) => {
  const prefix = '一行文字\r\n'.repeat(180) + '🙂'
  const value = prefix + '上海 <img src=x>\r\n' + 'tail\r\n'.repeat(80)
  const hit = await setup(page, 'string', { string_val: value }, {
    kind: 'text', identity: '', value, match: '上海', offset: [...prefix].length + 1, readOnly: true,
  })
  await hit.click()
  const editor = active(page), area = editor.locator('textarea')
  await expect(editor.locator('mark.value-mark')).toHaveText('上海')
  await expect(editor.locator('mark.value-mark')).toBeInViewport()
  await expect(editor.locator('img')).toHaveCount(0)
  await expect(area).not.toBeFocused()
  await expect(area).toHaveValue(value.replaceAll('\r\n', '\n'))
  await expect(area).toHaveAttribute('readonly', '')
  await expect(page.locator('.key-tab.dirty')).toHaveCount(0)
  await expect.poll(() => area.evaluate(el => el.scrollTop)).toBeGreaterThan(1000)
  await area.evaluate(el => { el.scrollTop = 0 })
  await expect(editor.locator('mark.value-mark')).not.toBeInViewport()
  await editor.getByText('重新定位').click()
  await expect(editor.locator('mark.value-mark')).toBeInViewport()
  await editor.getByRole('button', { name: '关闭定位' }).click()
  await expect(editor.locator('.value-location, mark')).toHaveCount(0)
  expect(await reads(page)).toEqual([0])
})

test('a long List jumps straight to the hit page, preserves absolute numbering and restores normal browsing', async ({ page }) => {
  const list_val = Array.from({ length: 600 }, (_, i) => `A/DB2 item ${i}`)
  const result = await setup(page, 'list', { list_val }, {
    kind: 'index', location: '599', identity: '599', value: list_val[599], offset: 7, match: 'item 599',
  })
  await result.dblclick()
  const editor = active(page)
  await expect(editor.locator('.list-window')).toContainText('从下标 580')
  await expect(editor.locator('.value-hit .idx-badge')).toHaveText('600')
  await expect(editor.locator('.value-hit mark')).toHaveText('item 599')
  await expect(editor.locator('.value-hit mark')).toBeInViewport()
  await expect(editor.locator('.btn-add')).toBeDisabled()
  await expect(page.locator('.key-header .ttl-chip')).toBeDisabled()
  await expect(page.locator('.key-header .header-delete-confirm')).toHaveCount(0)
  await editor.locator('.value-hit .item-val').dblclick()
  await expect(editor.locator('.list-item input')).toHaveCount(0)
  await expect(editor.locator('.value-hit button')).toHaveCount(1)
  await expect(page.locator('.key-tab.preview')).toHaveCount(0)
  expect(await reads(page)).toEqual([580])
  await editor.getByText('从头查看').click()
  await expect(editor.locator('.idx-badge').first()).toHaveText('1')
  await expect(editor.locator('.btn-add')).toBeEnabled()
  await expect(editor.locator('.list-window, .value-location')).toHaveCount(0)
  await result.click()
  await expect(editor.locator('.value-location.offPage')).toContainText('item 599')
  expect(await reads(page)).toEqual([580, 0])
  await editor.getByText('查看命中页').click()
  await expect(editor.locator('.value-hit .idx-badge')).toHaveText('600')
  expect(await reads(page)).toEqual([580, 0, 580])
})

test('an existing inline List draft prevents automatic and explicit page jumps', async ({ page }) => {
  const list_val = Array.from({ length: 60 }, (_, i) => `row ${i}`)
  const result = await setup(page, 'list', { list_val }, {
    kind: 'index', location: '59', identity: '59', value: list_val[59], match: 'row 59',
  })
  await page.evaluate(async () => {
    const { useWorkspaceStore } = await import('/src/stores/workspace.js')
    await useWorkspaceStore().selectKey('demo:list')
  })
  const editor = active(page)
  await editor.locator('.list-item .item-val').first().dblclick()
  await editor.locator('.list-item input').fill('draft')
  await result.click()
  await expect(editor.locator('.value-location.draft')).toContainText('row 59')
  await expect(editor.getByText('查看命中页')).toHaveCount(0)
  await expect(editor.locator('.list-item input')).toHaveValue('draft')
  expect(await reads(page)).toEqual([0])
})

test('locates a virtualized Stream field by message ID after variable-height entries', async ({ page }) => {
  const stream_val = Array.from({ length: 200 }, (_, i) => ({ id: `${300 - i}-0`, fields: i % 2 ? { a: 'one' } : { a: 'two', b: 'three' } }))
  stream_val[165].fields.city = '上海'
  const result = await setup(page, 'stream', { stream_val }, {
    kind: 'stream_value', identity: '135-0 / city', location: '135-0 / city', value: '上海', match: '上海',
  })
  await result.click()
  const editor = active(page)
  await expect(editor.locator('.value-hit .entry-id')).toHaveText('135-0')
  await expect(editor.locator('.field-val mark')).toBeInViewport()
  await editor.locator('.stream-wrap').evaluate(el => { el.scrollTop = 0 })
  await expect(editor.locator('mark.value-mark')).toHaveCount(0)
  await editor.getByText('重新定位').click()
  await expect(editor.locator('.field-val mark')).toBeInViewport()
  expect(await reads(page)).toEqual([0])
})

test('a List hit follows its original index after sorting and respects an existing member filter', async ({ page }) => {
  const result = await setup(page, 'list', { list_val: ['aaa', 'same', 'same', 'zzz'] }, {
    kind: 'index', location: '1', identity: '1', value: 'same', match: 'same',
  })
  await result.click()
  const editor = active(page)
  await expect(editor.locator('.value-hit .idx-badge')).toHaveText('2')
  await editor.locator('.sortable-col').click()
  await expect(editor.locator('.value-hit .idx-badge')).toHaveText('2')
  await expect(editor.locator('.value-mark')).toHaveCount(1)
  await editor.locator('.search-input').fill('other')
  await editor.locator('.search-input').press('Enter')
  await expect(editor.locator('.item-val')).toHaveText('other')
  await result.click()
  await expect(editor.locator('.value-location.filtered')).toBeVisible()
  await expect(editor.locator('.search-input')).toHaveValue('other')
  await expect(editor.locator('.value-mark')).toHaveCount(0)
  expect(await reads(page)).toEqual([0])
})

test('locates a virtualized hash row, including text beyond the clipped column', async ({ page }) => {
  const hash_val = Object.fromEntries(Array.from({ length: 300 }, (_, i) => ['field' + i, 'other']))
  const prefix = '文'.repeat(240)
  hash_val.field279 = prefix + '上海'
  const result = await setup(page, 'hash', { hash_val }, {
    kind: 'value', identity: 'field279', value: hash_val.field279, location: 'field279', match: '上海', offset: 241,
  })
  await result.click()
  const editor = active(page)
  await expect(editor.locator('.value-hit .field-cell')).toHaveText('field279')
  await expect(editor.locator('.value-cell mark')).toBeInViewport()
  await expect(editor.locator('.value-hit .val-preview')).toHaveText(hash_val.field279)
  expect(await editor.locator('[data-vrow]').count()).toBeLessThan(100)
  await page.locator('.value-search .back').click()
  await expect(editor.locator('.value-location, mark')).toHaveCount(0)
  expect(await reads(page)).toEqual([0])
})

for (const [type, data, kind, identity, value, match, location, selector] of [
  ['hash', { hash_val: { city: 'other' } }, 'field', 'city', 'other', 'city', '', '.field-cell'],
  ['set', { set_val: ['same suffix', 'same'] }, 'member', 'same', '✓', 'same', '', '.val-preview'],
  ['zset', { zset_val: [{ member: 'a', score: 42 }, { member: 'b', score: 42 }] }, 'score', 'b', '42', '42', 'b', '.score-cell'],
  ['zset', { zset_val: [{ member: 'apple', score: 42 }] }, 'member', 'apple', '42', 'app', '42', '.member-cell'],
  ['stream', { stream_val: [{ id: '5-0', fields: { 'city / name': 'other' } }] }, 'stream_field', '5-0 / city / name', 'other', 'city', '5-0', '.field-key'],
  ['stream', { stream_val: [{ id: '5-0', fields: { x: 'hello', y: 'hello' } }] }, 'stream_value', '5-0 / y', 'hello', 'hello', '5-0 / y', '.field-val'],
]) {
  test(`highlights only the targeted ${type} ${kind} cell`, async ({ page }) => {
    const result = await setup(page, type, data, { kind, identity, value, match, location })
    await result.click()
    const editor = active(page)
    await expect(editor.locator('.value-mark')).toHaveCount(1)
    await expect(editor.locator(`.value-hit ${selector} mark`)).toHaveText(match)
    if (kind === 'score') await expect(editor.locator('.value-hit .member-cell')).toHaveText('b')
    if (kind === 'stream_value') await expect(editor.locator('.field-pair:has(mark) .field-key')).toHaveText('y')
    await page.locator('.value-search .query input').fill('changed')
    await expect(editor.locator('.value-location, mark')).toHaveCount(0)
    expect(await reads(page)).toEqual([0])
  })
}

test('differing data and unsaved drafts use the original search excerpt without rewriting the tab', async ({ page }) => {
  const result = await setup(page, 'string', { string_val: 'hit changed' }, {
    kind: 'text', identity: '', value: 'hit server', match: 'hit',
  })
  await result.click()
  const editor = active(page)
  await expect(editor.locator('.value-location.changed mark')).toHaveText('hit')
  await expect(editor.locator('.text-highlight')).toHaveCount(0)
  await editor.locator('textarea').fill('draft')
  await result.click()
  await expect(editor.locator('.value-location.draft')).toContainText('已保留草稿')
  await expect(editor.locator('textarea')).toHaveValue('draft')
  await expect(page.locator('.key-tab.dirty')).toHaveCount(1)
  expect(await reads(page)).toEqual([0])
})

async function jsonResult(page, value, match, options = {}) {
  const anchor = valueAnchor('', value)
  const hits = []
  for (let i = value.indexOf(match); i >= 0 && hits.length < 20; i = value.indexOf(match, i + match.length)) {
    hits.push({ kind: 'text', anchor, match, offset: [...value.slice(0, i)].length + 1 })
  }
  expect(hits.length).toBeGreaterThan(0)
  return setup(page, 'string', { string_val: value }, {
    identity: '', value, ...hits[0], additional: hits.slice(1), ...options,
  })
}

test('JSON result opens at the right nested field, switches occurrences and copies the exact path', async ({ page }) => {
  const value = '{"note":"🙂",\r\n"users":[{"上海市":"上海"},{"0":{"a.b/~":"上海上海"}}],"extra":[1]}'
  const result = await jsonResult(page, value, '上海', { readOnly: true })
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.pathCopied = text } } })
  })
  await result.click()
  const editor = active(page)
  const tree = editor.locator('.json-tree')
  const path = editor.locator('.copy-path code')
  await expect(tree.locator('.value-hit .json-key mark')).toHaveText('上海')
  await expect(path).toHaveText('$.users[0]["上海市"]')
  await expect(tree.locator('[data-vkey="/extra/0"]')).toHaveCount(0)
  await tree.locator('[data-vkey="/extra"]').click()
  await editor.getByLabel('下一处').click()
  await expect(tree.locator('.json-value mark')).toHaveText('上海')
  await expect(tree.locator('.json-key mark')).toHaveCount(0)
  await page.locator('.value-search').getByLabel('下一处').click()
  await expect(path).toHaveText('$.users[1]["0"]["a.b/~"]')
  await expect(tree.locator('.value-hit')).toHaveAttribute('data-vkey', '/users/1/0/a.b~1~0')
  await expect(tree.locator('[data-vkey="/extra/0"]')).toBeVisible()
  await editor.getByRole('button', { name: '复制 JSONPath' }).click()
  await expect(editor.locator('.copy-path')).toContainText('已复制')
  expect(await page.evaluate(() => window.pathCopied)).toBe('$.users[1]["0"]["a.b/~"]')
  await editor.getByLabel('下一处').click()
  await expect(editor.locator('.copy-path')).toContainText('复制 JSONPath')
  expect(await tree.locator('.json-value mark').evaluate(el => el.previousSibling.textContent)).toBe('"上海')
  await expect(tree.locator('mark')).toHaveCount(1)
  await expect(page.locator('.value-search .steps')).toContainText('4 / 4')
  await tree.locator('[data-vkey="/users"]').click()
  await expect(tree.locator('mark')).toHaveCount(0)
  await editor.getByText('重新定位').click()
  await expect(tree.locator('mark')).toBeInViewport()
  await editor.getByRole('button', { name: '文本', exact: true }).click()
  await expect(editor.locator('.text-highlight mark')).toHaveText('上海')
  await expect(editor.locator('textarea')).toHaveValue(value.replaceAll('\r\n', '\n'))
  await expect(editor.locator('textarea')).toHaveAttribute('readonly', '')
  await result.click()
  await expect(editor.locator('.text-highlight mark')).toHaveText('上海')
  await editor.getByRole('button', { name: '树形', exact: true }).click()
  await expect(path).toHaveText('$.users[1]["0"]["a.b/~"]')
  await page.locator('.value-search .back').click()
  await expect(editor.locator('.value-location, mark')).toHaveCount(0)
  await expect(tree.locator('[data-vkey="/users/1"]')).toHaveCount(0)
  await expect(page.locator('.key-tab.dirty')).toHaveCount(0)
  expect(await reads(page)).toEqual([0])
  expect(await page.evaluate(() => window.searchCount)).toBe(1)
})

test('JSON tree filter and manual expansions survive result clicks and restore the current match on clear', async ({ page }) => {
  const value = '{"users":[{"city":"上海"},{"city":"上海"}],"other":{"note":"keep"}}'
  const result = await jsonResult(page, value, '上海')
  await page.evaluate(async () => {
    const { useWorkspaceStore } = await import('/src/stores/workspace.js')
    await useWorkspaceStore().selectKey('demo:string')
  })
  const editor = active(page)
  await editor.getByRole('button', { name: '树形', exact: true }).click()
  await editor.locator('[data-vkey="/other"]').click()
  const filter = editor.getByRole('searchbox')
  await filter.fill('keep')
  await expect(editor.locator('.json-row')).toHaveCount(1)
  await result.click()
  await expect(editor.locator('.value-location.treeFilter')).toContainText('已保留树内筛选')
  await editor.getByLabel('下一处').click()
  await expect(filter).toHaveValue('keep')
  await expect(editor.locator('.json-tree mark, .copy-path')).toHaveCount(0)
  await filter.press('Escape')
  await expect(editor.locator('.copy-path code')).toHaveText('$.users[1].city')
  await expect(editor.locator('.json-tree mark')).toBeInViewport()
  await expect(filter).toBeFocused()
  await editor.getByLabel('关闭定位').click()
  await expect(editor.locator('[data-vkey="/other/note"]')).toBeVisible()
  await expect(editor.locator('[data-vkey="/users/1"]')).toHaveCount(0)
  expect(await reads(page)).toEqual([0])
})

test('JSON match preserves numeric spelling in an English dark virtualized tree', async ({ page }) => {
  const value = '[' + '{"id":1},'.repeat(680) + '{"sub":[{"id":9223372036854775807,"exp":1.2300e400}]}]'
  const result = await jsonResult(page, value, '5807')
  await page.evaluate(async () => {
    const { setLanguage } = await import('/src/i18n/index.js')
    const { useSettingsStore } = await import('/src/stores/settings.js')
    setLanguage('en')
    useSettingsStore().setTheme('dark')
  })
  await result.click()
  const editor = active(page)
  const tree = editor.locator('.json-tree')
  await expect(tree.locator('.value-hit mark')).toBeInViewport()
  await expect(tree.locator('.value-hit .json-value')).toHaveText('9223372036854775807')
  await expect(tree.locator('.json-value').filter({ hasText: '1.2300e400' })).toBeVisible()
  await expect(editor.getByRole('button', { name: 'Copy JSONPath' })).toContainText('$[680].sub[0].id')
  expect(await tree.locator('.json-row').count()).toBeLessThan(100)
  await tree.evaluate(el => { el.scrollTop = 0 })
  await expect(tree.locator('mark')).toHaveCount(0)
  await editor.getByRole('button', { name: 'Show again' }).click()
  await expect(tree.locator('mark')).toBeInViewport()
  await editor.locator('.btn-json').last().click()
  await expect(editor.locator('textarea')).toHaveValue(value)
  await expect(editor.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  expect(await reads(page)).toEqual([0])
})

test('JSON escapes highlight their decoded characters while text view preserves the raw match', async ({ page }) => {
  const value = String.raw`{"a/b":{"city":"\u4e0a\u6d77"}}`
  const raw = String.raw`\u4e0a\u6d77`
  const result = await jsonResult(page, value, raw)
  await result.click()
  const editor = active(page)
  await expect(editor.locator('.json-value mark')).toHaveText('上海')
  await expect(editor.locator('.copy-path code')).toHaveText('$["a/b"].city')
  await editor.locator('.btn-json').last().click()
  await expect(editor.locator('.text-highlight mark')).toHaveText(raw)
  await expect(editor.locator('textarea')).toHaveValue(value)
  expect(await reads(page)).toEqual([0])
})

test('partial escapes and an edited JSON draft never point at a guessed node', async ({ page }) => {
  const value = String.raw`{"name":"\u4e0a"}`
  const result = await jsonResult(page, value, '4e0a')
  await result.click()
  const editor = active(page)
  await expect(editor.locator('.text-highlight mark')).toHaveText('4e0a')
  await editor.locator('.btn-json').last().click()
  await expect(editor.locator('.value-location.tree')).toContainText('无法在树中准确定位')
  await expect(editor.locator('.copy-path, .json-row mark')).toHaveCount(0)
  await editor.locator('.btn-json').last().click()
  const draft = '{"draft":"4e0a"}'
  await editor.locator('textarea').fill(draft)
  await editor.locator('.btn-json').last().click()
  await result.click()
  await expect(editor.locator('.value-location.draft')).toBeVisible()
  await expect(editor.locator('.json-tree')).toContainText('draft')
  await expect(editor.locator('.copy-path, .json-row mark')).toHaveCount(0)
  await editor.locator('.btn-json').last().click()
  await expect(editor.locator('textarea')).toHaveValue(draft)
  expect(await reads(page)).toEqual([0])
})

test('a changed JSON value with the same matching characters keeps its own content without a path', async ({ page }) => {
  const value = '{"city":"上海","id":1}'
  const current = '{"city":"上海","id":2}'
  const result = await setup(page, 'string', { string_val: current }, {
    kind: 'text', identity: '', value, match: '上海', offset: 10,
  })
  await result.click()
  const editor = active(page)
  await expect(editor.locator('.value-location.changed')).toBeVisible()
  await expect(editor.locator('textarea')).toHaveValue(current)
  await editor.locator('.btn-json').last().click()
  await expect(editor.locator('.json-tree')).toContainText('上海')
  await expect(editor.locator('.json-tree mark, .copy-path')).toHaveCount(0)
  expect(await reads(page)).toEqual([0])
})

test('JSON tree reveals the actual occurrence beyond the visible column without moving input focus', async ({ page }) => {
  const value = JSON.stringify({ notes: ['x'.repeat(2000) + 'needle', 'needle'] })
  const result = await jsonResult(page, value, 'needle')
  await result.click()
  const editor = active(page), tree = editor.locator('.json-tree')
  await expect(tree.locator('mark')).toBeInViewport()
  await expect.poll(() => tree.evaluate(el => el.scrollLeft)).toBeGreaterThan(500)
  await editor.getByLabel('下一处').click()
  await expect(tree.locator('.value-hit')).toHaveAttribute('data-vkey', '/notes/1')
  await expect(tree.locator('mark')).toBeInViewport()
  await expect(editor.getByRole('searchbox')).not.toBeFocused()
  await page.locator('.value-search .query input').fill('reset')
  await expect(tree.locator('mark')).toHaveCount(0)
  await expect(editor.locator('.copy-path')).toHaveCount(0)
  expect(await reads(page)).toEqual([0])
})

for (const [name, value] of [['duplicate keys', '{"x":"first","x":"last"}'], ['invalid object', '{"x":"first"'], ['cross-node query', '{"x":"first"}']]) {
  test(`JSON result falls back to the original text for ${name}`, async ({ page }) => {
    const match = name === 'cross-node query' ? 'x":"first' : 'first'
    const result = await jsonResult(page, value, match)
    await result.click()
    await expect(active(page).locator('.text-highlight mark')).toHaveText(match)
    await expect(active(page).locator('.json-tree, .copy-path')).toHaveCount(0)
    await expect(active(page).locator('textarea')).toHaveValue(value)
    expect(await reads(page)).toEqual([0])
  })
}
