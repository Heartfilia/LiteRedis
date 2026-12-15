import { expect, test } from '@playwright/test'
import { installWailsMock } from './wails-mock.js'

async function open(page) {
  await installWailsMock(page, { keyCount: 25 })
  await page.goto('/')
  await page.evaluate(() => {
    window.calls = []
    window.go.main.App = new Proxy(window.go.main.App, { get(target, method) {
      return async (...args) => {
        window.calls.push([method, ...args])
        if (method === 'GetValue') return { key: args[1], type: 'string', ttl: -1, string_val: 'original' }
        if (method === 'ReadKeyForCompare') return { type: 'string', ttl: 0, state: 'ok', rows: [['$', `{"n":900719925474099${args[1]}}`]] }
        if (method === 'InspectLoadedKeys') return args[2].map((name, i) => ({ name, type: 'string', ttl: -1, bytes: i ? -1 : 20, count: 1 }))
        if (method === 'BatchSetKeysTTL') return { success: true, affected: args[1].length }
        return target[method](...args)
      }
    } })
  })
  await page.locator('.conn-item .conn-main').first().click()
  await expect(page.locator('.tree-scroll .node-row').first()).toBeVisible()
  await page.locator('.tree-bulk-btn[title="展开全部"]').click()
  await page.locator('.tree-scroll .leaf-row').first().click()
  await expect(page.locator('.ttl-chip')).toBeVisible()
}

test('TTL rejects past dates, saves presets and requires typed production batch confirmation', async ({ page }) => {
  await open(page)
  await page.locator('.ttl-chip').click()
  const form = page.locator('.ttl-form')
  await form.getByText('指定时间').click()
  await form.locator('[type=datetime-local]').fill('2000-01-01T01:02:03')
  await form.locator('[type=submit]').click()
  await expect(form.getByRole('alert')).toBeVisible()
  await form.getByText('相对时间').click()
  await form.getByText('5分', { exact: true }).click()
  await form.locator('[type=submit]').click()
  await expect(form).toHaveCount(0)
  expect(await page.evaluate(() => window.calls.filter(c => c[0] === 'SetTTL'))).toEqual([['SetTTL', 'conn-dev', expect.any(String), 300]])
  await page.evaluate(async () => {
    const { useConnectionsStore } = await import('/src/stores/connections.js')
    useConnectionsStore().connections[0].environment = 'production'
  })
  await page.locator('.tree-bulk-btn[title="多选模式"]').click()
  await page.locator('.tree-scroll input[type=checkbox]').first().check()
  await page.locator('.batch-btn').filter({ hasText: 'TTL' }).click()
  await form.getByText('永久有效').click()
  await form.locator('[type=submit]').click()
  await expect(page.locator('.confirmation-accept')).toBeDisabled()
  expect(await page.evaluate(() => window.calls.some(c => c[0] === 'BatchSetKeysTTL'))).toBe(false)
  await page.locator('.confirmation-typed input').fill('CONFIRM')
  await page.locator('.confirmation-accept').click()
  await expect(form).toHaveCount(0)
  expect(await page.evaluate(() => window.calls.filter(c => c[0] === 'BatchSetKeysTTL'))).toEqual([['BatchSetKeysTTL', 'conn-dev', expect.any(Array), -1]])
})

test('filters inspect only loaded keys on demand and exclude unknown memory', async ({ page }) => {
  await open(page)
  await page.getByText('高级筛选').click()
  const panel = page.locator('.filter-panel')
  await panel.getByLabel('内存 (B) 最小').fill('0')
  expect(await page.evaluate(() => window.calls.some(c => c[0] === 'InspectLoadedKeys'))).toBe(false)
  await panel.getByText(/补充已加载/).click()
  await expect(panel.getByRole('status')).toContainText('已更新')
  await panel.locator('.apply').click()
  await expect(page.locator('.filter-toggle')).toContainText('1/25')
  expect(await page.evaluate(() => window.calls.filter(c => c[0] === 'ScanKeys').length)).toBe(1)
  await page.getByLabel('清除筛选').click()
  await expect(page.locator('.filter-toggle')).not.toContainText('1/25')
})

test('focus refresh applies read-only metadata, not local services; dark English compare uses explicit DBs', async ({ page }) => {
  await open(page)
  await page.evaluate(async () => {
    const { useSettingsStore } = await import('/src/stores/settings.js')
    useSettingsStore().setTheme('dark')
    window.calls = []
    window.go.main.App = new Proxy(window.go.main.App, { get(target, method) {
      if (method === 'ListConnections') return async () => (await target.ListConnections()).map(c => ({ ...c, read_only: true, updated_at: 'v2' }))
      if (method === 'GetSettings') return async () => ({ ...await target.GetSettings(), revision: 1, language: 'en', local_api_enabled: true })
      if (method === 'SyncConnections') return async db => { window.calls.push([method, db]); return [] }
      return target[method]
    } })
    window.dispatchEvent(new Event('focus'))
  })
  await expect(page.locator('.ttl-chip')).toBeDisabled()
  await expect(page.getByText(/Local API settings changed/)).toBeVisible()
  await page.locator('.compare-key').click()
  const modal = page.locator('.compare-mask.dark')
  await modal.locator('input[type=number]').fill('3')
  await modal.getByRole('button', { name: 'Compare', exact: true }).click()
  await expect(modal).toContainText('JSON structure')
  await expect(modal).toContainText('9007199254740993')
  await expect(modal).toContainText('<1s')
  expect(await page.evaluate(() => window.calls.filter(c => /^(SyncConnections|ReadKeyForCompare|SelectDB|SaveSettings|SetTTL|Connect)$/.test(c[0])))).toEqual([
    ['SyncConnections', { 'conn-dev': 0 }], ['ReadKeyForCompare', 'conn-dev', 0, expect.any(String)], ['ReadKeyForCompare', 'conn-dev', 3, expect.any(String)],
  ])
})
