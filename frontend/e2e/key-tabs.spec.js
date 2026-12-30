import { test, expect } from '@playwright/test'
import { installWailsMock } from './wails-mock.js'

async function setup(page) {
  await installWailsMock(page, { keyCount: 40 })
  await page.goto('/')
  await page.evaluate(() => {
    const db = {}
    window.writes = []
    window.reads = []
    window.values = {}
    window.go.main.App = new Proxy(window.go.main.App, { get(target, name) {
      if (name === 'SelectDB') return async (id, index) => { db[id] = index; return { success: true } }
      if (name === 'GetValue') return async (id, key) => {
        const label = `${id}/${db[id] || 0}/${key}`
        window.reads.push(label)
        return { key, type: 'string', string_val: label, ttl: 30, edit_token: `token:${label}`, ...window.values[key] }
      }
      if (['SetStringChecked', 'ZAdd', 'LSet', 'DeleteKey'].includes(name)) return async (...args) => {
        window.writes.push([name, ...args])
        if (window.delayWrite) return new Promise(resolve => { window.finish = resolve })
        return { success: true, edit_token: 'next' }
      }
      return target[name]
    } })
  })
  await page.locator('.conn-item .conn-main').first().click()
  await page.locator('.tree-bulk-btn[title="展开全部"]').click()
  const rows = page.locator('.tree-scroll .leaf-row')
  await expect(rows.nth(3)).toBeVisible()
  const names = await rows.locator('.leaf-label').evaluateAll(labels => labels.map(label => label.title))
  return { rows, names, tabs: page.locator('.key-tab'), input: page.locator('.editor-body:visible .string-editor textarea') }
}

test('preview replacement, double-click pin, reorder, middle close and localized menus', async ({ page }) => {
  const { rows, names, tabs } = await setup(page)
  await rows.first().click()
  await rows.nth(1).click()
  await expect(tabs).toHaveCount(1)
  await expect(tabs).toHaveClass(/preview/)
  await rows.nth(1).dblclick()
  await rows.nth(2).dblclick()
  await rows.nth(3).click()
  await expect(tabs.locator('.key-tab-name')).toHaveText(names.slice(1, 4))
  await tabs.last().dblclick()
  await expect(page.locator('.key-tab.preview')).toHaveCount(0)
  await tabs.last().dragTo(tabs.first(), { targetPosition: { x: 4, y: 12 } })
  await expect(tabs.locator('.key-tab-name')).toHaveText([names[3], names[1], names[2]])
  await tabs.last().click({ button: 'middle' })
  await expect(tabs).toHaveCount(2)
  await page.evaluate(async () => {
    const { useSettingsStore } = await import('/src/stores/settings.js')
    const { setLanguage } = await import('/src/i18n/index.js')
    setLanguage('en')
    useSettingsStore().setTheme('dark')
  })
  await tabs.first().click({ button: 'right' })
  await expect(page.locator('.theme-dark .key-tab-menu')).toBeVisible()
  await page.getByRole('menuitem', { name: 'Close tabs to the right' }).click()
  await expect(tabs.locator('.key-tab-name')).toHaveText([names[3]])
  await page.keyboard.press('Control+w')
  await expect(tabs).toHaveCount(0)
  await expect(rows.first()).toBeVisible()
})

test('two drafts survive tab changes; refresh, close and save touch only the indicated key', async ({ page }) => {
  const { rows, names, tabs, input } = await setup(page)
  await rows.first().click()
  await input.fill('first draft')
  await rows.nth(1).click()
  await input.fill('second draft')
  await expect(page.locator('.key-tab.dirty:not(.preview)')).toHaveCount(2)
  await tabs.first().click()
  await expect(input).toHaveValue('first draft')
  await page.keyboard.press('Meta+r')
  await page.locator('.confirmation-cancel').click()
  await expect(input).toHaveValue('first draft')
  await tabs.last().locator('button').click()
  await expect(page.getByRole('alertdialog')).toContainText('1 个标签')
  await page.keyboard.press('Escape')
  await tabs.last().click()
  await expect(input).toHaveValue('second draft')
  await page.locator('.editor-body:visible').getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.locator('.key-tab.dirty')).toHaveCount(1)
  expect(await page.evaluate(() => window.writes)).toEqual([
    ['SetStringChecked', 'conn-dev', 0, names[1], 'second draft', `token:conn-dev/0/${names[1]}`],
  ])
  await tabs.first().click()
  await tabs.last().click()
  await expect(input).toHaveValue('second draft')
  await page.keyboard.press('Meta+r')
  await expect(input).toHaveValue(`conn-dev/0/${names[1]}`)
  expect(await page.evaluate(() => window.reads)).toEqual([names[0], names[1], names[1]].map(k => `conn-dev/0/${k}`))
  await page.evaluate(() => window.__wailsMock.emit('app:close-key'))
  await expect(input).toHaveValue('first draft')
  await expect(tabs).toHaveCount(1)
})

test('group close prompts once, skips the retained draft and can be cancelled', async ({ page }) => {
  const { rows, tabs, input } = await setup(page)
  for (const index of [0, 1, 2]) {
    await rows.nth(index).click()
    await input.fill(`draft ${index}`)
  }
  for (const choice of ['cancel', 'accept']) {
    await expect(tabs).toHaveCount(3)
    await tabs.nth(1).click({ button: 'right' })
    await page.getByRole('menuitem', { name: '关闭其他标签' }).click()
    await expect(page.getByRole('alertdialog')).toContainText('2 个标签')
    await page.locator(`.confirmation-${choice}`).click()
  }
  await expect(tabs).toHaveCount(1)
  await expect(input).toHaveValue('draft 1')
  expect(await page.evaluate(() => window.writes)).toEqual([])
})

test('closing a Hash modal leaves both its add form and a background String draft intact', async ({ page }) => {
  const { rows, names, tabs, input } = await setup(page)
  await page.evaluate(key => { window.values[key] = { type: 'hash', hash_val: { field: 'original' }, total_count: 1 } }, names[1])
  await rows.first().click()
  await input.fill('unsaved string')
  await rows.nth(1).click()
  await page.locator('.hash-editor .btn-add').click()
  const field = page.locator('.hash-editor .add-row input').first()
  await field.fill('pending field')
  await page.locator('.hash-editor .btn-tiny').filter({ hasText: '编辑' }).first().click()
  await page.locator('.expand-textarea').fill('inner draft')
  await page.keyboard.press('Escape')
  await page.locator('.confirmation-accept').click()
  await expect(page.locator('.expand-modal')).toHaveCount(0)
  await expect(field).toHaveValue('pending field')
  await tabs.first().click()
  await expect(input).toHaveValue('unsaved string')
  await expect(page.locator('.key-tab.dirty')).toHaveCount(2)
  expect(await page.evaluate(() => window.writes)).toEqual([])
})

test('List and ZSet keep independent inline edits, virtual scroll and search without blur writes', async ({ page }) => {
  const { rows, names, tabs } = await setup(page)
  await page.evaluate(([a, b]) => {
    window.values[a] = { type: 'list', list_val: Array.from({ length: 600 }, (_, i) => `value-${i}`), total_count: 600 }
    window.values[b] = { type: 'zset', zset_val: [{ member: 'member', score: 12 }], total_count: 1 }
  }, names)
  await rows.first().click()
  const list = page.locator('.list-wrap')
  await page.locator('.list-editor .search-input').fill('value-50')
  await list.evaluate(el => { el.scrollTop = 5400 })
  const row = list.locator('.item-val').filter({ hasText: /^value-150$/ })
  await row.dblclick()
  await list.locator('input').fill('list draft')
  const offset = await list.evaluate(el => el.scrollTop)
  expect(offset).toBeGreaterThan(1000)
  await rows.nth(1).click()
  await page.locator('.score-text').click()
  const score = page.locator('.zset-editor tbody input')
  await score.fill('88')
  await tabs.first().click()
  await expect(list.locator('input')).toHaveValue('list draft')
  await expect(page.locator('.list-editor .search-input')).toHaveValue('value-50')
  expect(await list.evaluate(el => el.scrollTop)).toBe(offset)
  await tabs.last().click()
  await expect(score).toHaveValue('88')
  await expect(page.locator('.key-tab.dirty')).toHaveCount(2)
  expect(await page.evaluate(() => window.writes)).toEqual([])
})

test('saving blocks switching, unknown result and read-only protection follow the draft', async ({ page }) => {
  const { rows, input, tabs } = await setup(page)
  await rows.first().click()
  await input.fill('critical draft')
  await page.evaluate(() => { window.delayWrite = true })
  const save = page.locator('.editor-body:visible').getByRole('button', { name: '保存', exact: true })
  await save.click()
  await rows.nth(1).click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.locator('.confirmation-cancel').click()
  await expect(tabs).toHaveCount(1)
  await page.evaluate(() => window.finish({ success: false, code: 'outcome_unknown' }))
  await expect(page.locator('.write-warning')).toBeVisible()
  await rows.nth(1).click()
  await expect(tabs).toHaveCount(2)
  await tabs.first().click()
  await expect(input).toHaveValue('critical draft')
  await expect(save).toBeDisabled()
  await page.evaluate(async () => {
    const { useConnectionsStore } = await import('/src/stores/connections.js')
    useConnectionsStore().connections[0].read_only = true
  })
  for (const tab of [tabs.last(), tabs.first()]) {
    await tab.click()
    await expect(input).toHaveAttribute('readonly', '')
  }
  expect(await page.evaluate(() => window.writes.length)).toBe(1)
})

test('same key never shares a value or edit token across connections and databases', async ({ page }) => {
  const { rows, names, tabs, input } = await setup(page)
  const conns = page.locator('.conn-item .conn-main')
  await rows.first().dblclick()
  await rows.nth(1).click()
  await input.fill('other draft')
  await tabs.first().click()
  await page.locator('.db-select').selectOption('2')
  await page.locator('.confirmation-cancel').click()
  await expect(tabs).toHaveCount(2)
  await expect(page.locator('.db-select')).toHaveValue('0')
  await conns.nth(1).click()
  await page.locator('.confirmation-accept').click()
  await expect(tabs).toHaveCount(0)
  await page.locator('.tree-bulk-btn[title="展开全部"]').click()
  await rows.first().click()
  await expect(input).toHaveValue(`conn-prod/0/${names[0]}`)
  await conns.first().click()
  await expect(tabs).toHaveCount(2)
  await expect(input).toHaveValue(`conn-dev/0/${names[0]}`)
  await page.locator('.db-select').selectOption('2')
  await expect(tabs).toHaveCount(0)
  await rows.first().click()
  await expect(input).toHaveValue(`conn-dev/2/${names[0]}`)
  await input.fill('db 2')
  await page.locator('.editor-body:visible').getByRole('button', { name: '保存', exact: true }).click()
  expect(await page.evaluate(() => window.writes)).toEqual([
    ['SetStringChecked', 'conn-dev', 2, names[0], 'db 2', `token:conn-dev/2/${names[0]}`],
  ])
})
