import { expect, test } from '@playwright/test'
import { installWailsMock } from './wails-mock.js'

test('migration failure reports the error without starting onboarding or marking notes', async ({ page }) => {
  await installWailsMock(page, { connections: [] })
  await page.addInitScript(() => {
    window.startupWrites = []
    window.go.main.App = new Proxy(window.go.main.App, { get(target, method) {
      if (method === 'ListConnections' || method === 'GetSettings') return async () => { throw new Error('configuration migration failed') }
      if (['CompleteOnboarding', 'MarkVersionSeen', 'SaveSettings', 'SaveConnection'].includes(method)) {
        return async () => { window.startupWrites.push(method); return { success: true } }
      }
      return target[method]
    } })
  })
  await page.goto('/')
  await expect(page.locator('.app-toast')).toContainText('configuration migration failed')
  await expect(page.locator('.welcome-overlay, .wn-overlay')).toHaveCount(0)
  expect(await page.evaluate(() => window.startupWrites)).toEqual([])
})

// Only the saved connection is shared. Each window keeps its own Wails session
// (DB, active endpoint, connection state) and independent Vue editor.
test('two windows share changes but keep DB and drafts local and reject stale forms', async ({ context, page }) => {
  const portable = await context.newPage()
  const profiles = [{ id: 'shared', name: 'shared', host: 'first.invalid', port: 6379, db: 0, updated_at: 'v1' }]
  const writes = []
  let revision = 1
  await context.exposeFunction('sharedProfiles', () => profiles)
  await context.exposeFunction('saveProfile', config => {
    if (profiles[0].updated_at !== config.updated_at) {
      return { success: false, message: 'configuration changed or was deleted; reopen before saving' }
    }
    profiles[0] = { ...config, updated_at: `v${++revision}` }
    return { success: true }
  })
  await context.exposeFunction('recordWrite', method => writes.push(method))
  for (const [windowPage, db] of [[page, 2], [portable, 5]]) {
    await installWailsMock(windowPage, { keyCount: 2 })
    await windowPage.addInitScript(() => {
      let selectedDB = 0
      let endpoint
      window.go.main.App = new Proxy(window.go.main.App, { get(target, method) {
        if (method === 'ListConnections') return window.sharedProfiles
        if (method === 'SaveConnection') return window.saveProfile
        if (method === 'Connect') return async (_, version, db) => {
          const [profile] = await window.sharedProfiles()
          if (profile.updated_at !== version) return { success: false, stale: true }
          endpoint = profile.host
          selectedDB = db === -1 ? profile.db : db
          return { success: true, init_db: selectedDB }
        }
        if (method === 'SyncConnections') return async () => {
          const [profile] = await window.sharedProfiles()
          return { connections: [profile], disconnected: endpoint === profile.host ? [] : [profile.id] }
        }
        if (method === 'SelectDB') return async (_, db) => { selectedDB = db; return { success: true } }
        if (method === 'GetValue') return async (_, key) => ({ key, type: 'string', string_val: `DB ${selectedDB}`, ttl: -1 })
        if (method === 'SetStringChecked' || method === 'SaveSettings') return () => window.recordWrite(method)
        return target[method]
      } })
    })
    await windowPage.goto('/')
    await windowPage.locator('.conn-main').click()
    await windowPage.locator('.db-select').selectOption(String(db))
    await expect(windowPage.locator('.db-select')).toHaveValue(String(db))
    await windowPage.locator('.tree-bulk-btn[title="展开全部"]').click()
    await windowPage.locator('.tree-scroll .leaf-row').first().click()
    await expect(windowPage.locator('.string-editor textarea')).toHaveValue(`DB ${db}`)
  }

  const focus = async p => {
    await p.bringToFront()
    await p.evaluate(() => window.dispatchEvent(new Event('focus')))
  }
  const edit = async p => {
    await p.locator('button[title="管理连接"]').click()
    await p.locator('.cm-sidebar .cm-conn-item').click()
  }
  await edit(page)
  await page.locator('#connection-name').fill('unsaved name')
  await edit(portable)
  await portable.locator('#connection-name').fill('from portable')
  await portable.locator('.connection-form .btn-primary').click()
  await expect(portable.locator('.cm-conn-item.selected .conn-name')).toHaveText('from portable')
  await focus(page)
  await expect(page.locator('.cm-conn-item .conn-name')).toHaveText('from portable')
  await page.locator('.connection-form .btn-primary').click()
  await expect(page.locator('.form-messages .err')).toContainText('重新打开')
  await expect(page.locator('#connection-name')).toHaveValue('unsaved name')
  expect(profiles[0].name).toBe('from portable')
  await page.locator('.cm-header .btn-close').click()
  const draft = page.locator('.string-editor textarea')
  await draft.fill('installed draft')

  await focus(portable)
  await portable.locator('#connection-readonly').check()
  await portable.locator('.connection-form .btn-primary').click()
  await expect(portable.locator('.ttl-chip')).toBeDisabled()
  await expect(portable.locator('.db-select')).toHaveValue('5')
  await expect(portable.locator('.string-editor textarea')).toHaveValue('DB 5')
  await focus(page)
  await expect(page.locator('.ttl-chip')).toBeDisabled()
  await expect(page.locator('.db-select')).toHaveValue('2')
  await expect(draft).toHaveValue('installed draft')

  await focus(portable)
  await portable.locator('#redis-host').fill('replacement.invalid')
  await portable.locator('#connection-readonly').uncheck()
  await portable.locator('.connection-form .btn-primary').click()
  await expect.poll(() => profiles[0].host).toBe('replacement.invalid')
  await focus(page)
  await expect(page.locator('.conn-main .conn-dot')).toHaveClass(/disconnected/)
  await expect(draft).toHaveValue('installed draft')
  await expect(page.locator('.string-editor').getByRole('button', { name: '保存', exact: true })).toBeDisabled()
  await page.locator('.conn-main').click()
  await page.locator('.confirmation-cancel').click()
  await expect(draft).toHaveValue('installed draft')
  await portable.close()
  await page.locator('.conn-main').click()
  await page.locator('.confirmation-accept').click()
  await expect(page.locator('.conn-main .conn-dot')).toHaveClass(/\bconnected\b/)
  await expect(page.locator('.db-select')).toHaveValue('0')
  await expect(draft).toHaveCount(0)
  expect(writes).toEqual([])
})
