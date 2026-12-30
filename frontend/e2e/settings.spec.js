import { expect, test } from '@playwright/test'
import { installWailsMock } from './wails-mock.js'

async function openSettings(page, { language = 'zh', theme = 'light', apiEnabled = false, settings = {}, operationRecords } = {}) {
  await installWailsMock(page)
  await page.goto('/')
  await page.evaluate(async ({ language, theme, apiEnabled, settings, operationRecords }) => {
    const { useSettingsStore } = await import('/src/stores/settings.js')
    const settingsStore = useSettingsStore()
    settingsStore.setTheme(theme)
    const original = window.go.main.App
    window.go.main.App = new Proxy(original, { get(target, method) {
      if (method === 'GetSettings') return async () => ({ ...await target.GetSettings(), language, local_api_enabled: apiEnabled, ...settings })
      if (method === 'GetAppVersion') return async () => 'dev'
      if (method === 'GetOperationRecords' && operationRecords) {
        return async query => {
          window.__operationQueries = [...(window.__operationQueries || []), structuredClone(query)]
          return { records: operationRecords.filter(record => !query.kind || record.kind === query.kind), total: operationRecords.length }
        }
      }
      if (method === 'ClearOperationRecords' && operationRecords) return async () => ({ success: true })
      return target[method]
    } })
  }, { language, theme, apiEnabled, settings, operationRecords })
  await page.locator('.btn-settings').click()
  await expect(page.locator('.settings-panel')).toBeVisible()
}

test('operation history filters metadata and clears without exposing payloads', async ({ page }) => {
  const operationRecords = [
    {
      id: 'record-1', at: '2026-12-30T08:00:00Z', kind: 'set', conn_id: 'conn-dev', conn_name: 'dev', db: 2,
      total: 1, succeeded: 1, skipped: 0, failed: 0, status: 'completed',
    },
    {
      id: 'record-2', at: '2026-12-30T09:00:00Z', kind: 'delete', conn_id: 'conn-dev', conn_name: 'dev', db: 2,
      total: 3, succeeded: 1, skipped: 1, failed: 1, status: 'partial_success', code: 'permission_denied',
    },
  ]
  await openSettings(page, { operationRecords })
  const history = page.locator('.operation-history')
  await expect(history.locator('.history-record')).toHaveCount(2)
  await expect(history).toContainText('部分成功')
  await expect(history).not.toContainText('user:')
  await history.locator('.history-field').nth(2).locator('select').selectOption('delete')
  await history.getByRole('button', { name: '筛选' }).click()
  await expect.poll(() => page.evaluate(() => window.__operationQueries.at(-1).kind)).toBe('delete')

  await history.getByRole('button', { name: '清空记录' }).click()
  await expect(page.locator('.confirmation-overlay')).toBeVisible()
  await page.locator('.confirmation-accept').click()
  await expect(page.locator('.confirmation-overlay')).toHaveCount(0)
})

for (const theme of ['light', 'dark', 'green', 'geek']) {
  test(`system materials retain settings contrast, focus and scroll boundaries (${theme})`, async ({ page }, testInfo) => {
    await openSettings(page, { theme })
    const panel = page.locator('.settings-panel')
    const dark = theme === 'dark' || theme === 'geek'
    const input = panel.locator('.count-input-row input').first()
    await expect(panel.locator('.setting-item').first()).toHaveCSS('box-shadow', 'none')
    await expect(panel.locator('.label-hint').first()).toHaveCSS('color', dark ? 'rgb(168, 182, 201)' : 'rgb(100, 116, 139)')
    await expect(panel.locator('.setting-item').first()).toHaveCSS('background-color', dark ? 'rgb(30, 41, 59)' : 'rgb(255, 255, 255)')
    await expect(page.locator('.settings-card')).toHaveCSS('border-radius', '18px')
    await input.focus()
    await expect(input).toHaveCSS('border-color', dark ? 'rgb(96, 165, 250)' : 'rgb(59, 130, 246)')
    await input.fill('0')
    await input.blur()
    await expect(input).toHaveClass(/input-invalid/)
    await input.focus()
    await expect(input).toHaveCSS('border-color', dark ? 'rgba(248, 113, 113, 0.9)' : 'rgba(239, 68, 68, 0.9)')
    await expect(panel.locator('.input-error-text').first()).toBeVisible()
    await panel.locator('.btn-save').click()
    await expect(page.locator('.settings-toast')).toContainText('只允许输入1到10000')
    await input.fill('200')
    await input.blur()
    await expect(panel.locator('.btn-save')).toBeEnabled()
    expect(await panel.locator('.settings-body').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    const headerTop = await panel.locator('.settings-header').evaluate(el => el.getBoundingClientRect().top)
    await panel.locator('.settings-body').evaluate(el => { el.scrollTop = el.scrollHeight })
    expect(await panel.locator('.settings-header').evaluate(el => el.getBoundingClientRect().top)).toBe(headerTop)
    await expect(panel.locator('.btn-save')).toBeInViewport()
    await panel.locator('.settings-body').evaluate(el => { el.scrollTop = 0 })
    await page.screenshot({ path: testInfo.outputPath(`settings-${theme}.png`), animations: 'disabled' })
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath(`workspace-${theme}.png`), animations: 'disabled' })
  })
}

test('update proxy address defaults to the local 1081 port on first use', async ({ page }) => {
  await openSettings(page)
  const panel = page.locator('.settings-panel')
  const proxyToggle = panel.locator('.setting-item').filter({ hasText: '启用代理' }).locator('input[type=checkbox]')
  await proxyToggle.check()

  const proxyInput = panel.locator('.proxy-url-input')
  await expect(proxyInput).toHaveValue('http://127.0.0.1:1081')

  await page.evaluate(() => {
    window.__savedUpdateSettings = []
    const original = window.go.main.App
    window.go.main.App = new Proxy(original, { get(target, method) {
      if (method === 'SaveSettings') {
        return async (values) => {
          window.__savedUpdateSettings.push(structuredClone(values))
          return { success: true }
        }
      }
      return target[method]
    } })
  })
  await panel.locator('.btn-save').click()

  await expect.poll(() => page.evaluate(() => window.__savedUpdateSettings.length)).toBe(1)
  const saved = await page.evaluate(() => window.__savedUpdateSettings[0])
  expect(saved.proxy_enabled).toBe(true)
  expect(saved.proxy_url).toBe('http://127.0.0.1:1081')
})

test('saved update proxy addresses are not replaced by the default', async ({ page }) => {
  await openSettings(page, { settings: { proxy_enabled: true, proxy_url: 'socks5://127.0.0.1:1080' } })
  await expect(page.locator('.settings-panel .proxy-url-input')).toHaveValue('socks5://127.0.0.1:1080')
})

for (const language of ['zh', 'en']) {
  for (const theme of ['light', 'dark']) {
    test(`settings groups software guides at the bottom, opens shortcuts subpage, and hides developer tools (${language}, ${theme})`, async ({ page }) => {
      // Even an enabled API and a dev build must not expose the developer group by default.
      await openSettings(page, { language, theme, apiEnabled: true })
      const panel = page.locator('.settings-panel')
      await expect(panel).toHaveClass(new RegExp(`theme-${theme}`))
      await expect(panel.locator('.local-api-item')).toHaveCount(0)
      await expect(panel.locator('.shortcuts-section')).toHaveCount(0)

      const titles = panel.locator('.settings-body .section-title')
      await expect(titles.last()).toHaveText(language === 'zh' ? '软件说明' : 'Software guide')
      await expect(titles.nth(await titles.count() - 2)).toHaveText(language === 'zh' ? '第三方平台数据导入' : 'Third-party platform import')

      const softwareGuide = panel.getByRole('region', { name: language === 'zh' ? '软件说明' : 'Software guide' })
      await expect(panel.locator('.settings-body > :last-child')).toHaveClass(/software-guide-section/)
      await softwareGuide.scrollIntoViewIfNeeded()
      const guideItems = softwareGuide.locator('.setting-item')
      await expect(guideItems).toHaveCount(2)
      await expect(guideItems.nth(0)).toContainText(language === 'zh' ? '版本新功能' : 'What’s new')
      await expect(guideItems.nth(0)).toContainText(language === 'zh' ? '查看新功能' : 'View new features')
      await expect(guideItems.nth(1)).toContainText(language === 'zh' ? '快捷键指示' : 'Keyboard shortcuts')
      await expect(guideItems.nth(1)).toContainText(language === 'zh' ? '查看快捷键' : 'View shortcuts')
      await expect(softwareGuide).not.toContainText('settings.')
      await softwareGuide.getByRole('button', { name: language === 'zh' ? '查看新功能' : 'View new features' }).click()
      await expect(page.locator('.wn-overlay')).toBeVisible()
      await expect(page.locator('.wn-notes')).toContainText(language === 'zh' ? '待发布更新' : 'Pending changes')
      await page.keyboard.press('Escape')
      await expect(page.locator('.wn-overlay')).toHaveCount(0)
      await expect(panel).toBeVisible()

      const thirdParty = panel.getByRole('region', { name: language === 'zh' ? '第三方平台数据导入' : 'Third-party platform import' })
      await thirdParty.scrollIntoViewIfNeeded()
      await expect(thirdParty.locator('.third-party-platform')).toHaveCount(2)
      await expect(thirdParty).not.toContainText(language === 'zh' ? '平台 1' : 'Platform 1')
      await expect(thirdParty.locator('.third-party-platform-index')).toHaveCount(0)
      await expect(thirdParty.locator('.third-party-platform-name')).toHaveText(['AnotherRedisDesktopManager', 'Tiny RDM'])
      await expect(thirdParty).toContainText('.ano')
      await expect(thirdParty).toContainText('.zip')
      const importButtons = thirdParty.getByRole('button', { name: language === 'zh' ? '导入配置文件' : 'Import config file' })
      await expect(importButtons).toHaveCount(2)
      await expect(importButtons.first()).toBeEnabled()
      await expect(importButtons.last()).toBeEnabled()
      await expect(thirdParty).toContainText(language === 'zh' ? '只新增连接' : 'only new connections')
      await expect(thirdParty.locator('input[type=file]')).toHaveCount(0)
      await expect(thirdParty).not.toContainText('settings.')
      expect(await thirdParty.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      expect(await panel.locator('.settings-body').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)

      // Clicking "View shortcuts" switches into the secondary subpage inside settings.
      await softwareGuide.getByRole('button', { name: language === 'zh' ? '查看快捷键' : 'View shortcuts' }).click()
      await expect(panel.locator('.settings-body')).toBeHidden()
      await expect(panel.locator('.settings-subpage-title')).toHaveText(language === 'zh' ? '快捷键说明' : 'Keyboard shortcuts')

      const shortcuts = panel.getByRole('region', { name: language === 'zh' ? '快捷键说明' : 'Keyboard shortcuts' })
      await expect(shortcuts).toBeVisible()
      await expect(shortcuts.locator('.shortcut-group')).toHaveCount(3)
      await expect(shortcuts.locator('.shortcut-row')).toHaveCount(10)
      await expect(shortcuts.locator('.shortcut-row dt')).toHaveText([
        'Cmd / Ctrl+K', 'Cmd / Ctrl+R', 'Cmd / Ctrl+W', 'Cmd / Ctrl+Q', 'Esc',
        '↑ / ↓', 'Enter', 'Tab', 'Enter', '↑ / ↓',
      ])
      await expect(shortcuts).toContainText(language === 'zh' ? 'macOS 使用 Cmd' : 'Use Cmd')
      await expect(shortcuts.locator('.shortcut-row').nth(2)).toContainText(language === 'zh' ? '仅关闭当前 key' : 'Close only the current key')
      await expect(shortcuts.locator('.shortcut-row').nth(3)).toContainText(language === 'zh' ? '无连接直接退出' : 'quit directly otherwise')
      await expect(shortcuts.locator('.shortcut-row').last()).toContainText(language === 'zh' ? '浏览历史命令' : 'browse command history')
      await expect(shortcuts).not.toContainText('settings.')
      // Keycaps use separate light/dark palettes and stay inside the scrollable subpage.
      const keycap = shortcuts.locator('kbd').first()
      expect(await keycap.evaluate(el => getComputedStyle(el).color)).toBe(theme === 'dark' ? 'rgb(226, 232, 240)' : 'rgb(51, 65, 85)')
      expect(await panel.locator('.settings-subpage-body').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)

      await panel.locator('.btn-subpage-back').click()
      await expect(panel.locator('.shortcuts-section')).toHaveCount(0)
      await expect(panel.locator('.settings-body')).toBeVisible()
    })
  }
}

test('developer API remains gated and appears after software guide at the very bottom when unlocked', async ({ page }) => {
  await openSettings(page)
  const panel = page.locator('.settings-panel')
  const title = panel.locator('.settings-title-trigger')
  await title.click({ clickCount: 4 })
  await expect(panel.locator('.local-api-item')).toHaveCount(0)
  await title.click()
  const titles = panel.locator('.settings-body .section-title')
  await expect(titles.last()).toHaveText('开发者')
  await expect(titles.nth(await titles.count() - 2)).toHaveText('软件说明')
  await expect(titles.nth(await titles.count() - 3)).toHaveText('第三方平台数据导入')
  await expect(panel.locator('.settings-body > :last-child')).toHaveClass(/local-api-item/)
  const api = panel.locator('.local-api-item')
  await expect(api).toContainText('API')
  await api.locator('.check-input').first().check()
  await expect(api.locator('.local-api-port')).toBeVisible()
  await api.locator('.check-input').nth(1).check()
  await expect(api).toContainText('关闭 Token 校验')
  // Reopening settings in the same session retains developer mode.
  await panel.locator('.btn-close').click()
  await page.locator('.btn-settings').click()
  await expect(page.locator('.settings-body .section-title').last()).toHaveText('开发者')
  // It is not persisted: a fresh app session hides all developer/API UI again.
  await page.reload()
  await page.locator('.btn-settings').click()
  await expect(page.locator('.local-api-item')).toHaveCount(0)
  await expect(page.locator('.settings-body .section-title').last()).toHaveText('软件说明')
})

test('release features, shortcuts subpage Escape return, and form draft preservation work together', async ({ page }) => {
  await openSettings(page)
  const panel = page.locator('.settings-panel')
  const proxyToggle = panel.locator('.setting-item').filter({ hasText: '启用代理' }).locator('input[type=checkbox]')
  await proxyToggle.check()
  await panel.locator('.proxy-url-input').fill('http://127.0.0.1:7890')

  await page.getByRole('button', { name: '查看新功能' }).click()
  await expect(page.locator('.wn-overlay')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.wn-overlay')).toHaveCount(0)

  await page.getByRole('button', { name: '查看快捷键' }).click()
  await expect(panel.locator('.settings-subpage-body')).toBeVisible()
  // Escape exits the shortcuts subpage first instead of closing the whole settings modal.
  await page.keyboard.press('Escape')
  await expect(panel.locator('.settings-subpage-body')).toHaveCount(0)
  await expect(panel.locator('.settings-body')).toBeVisible()
  await expect(panel.locator('.proxy-url-input')).toHaveValue('http://127.0.0.1:7890')

  // Footer back button in the shortcuts subpage also returns to main settings.
  await page.getByRole('button', { name: '查看快捷键' }).click()
  await panel.locator('.settings-footer').getByRole('button', { name: '返回设置' }).click()
  await expect(panel.locator('.settings-body')).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(page.locator('.settings-panel')).toHaveCount(0)
})
