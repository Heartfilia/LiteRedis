import { expect, test } from '@playwright/test'
import { installWailsMock } from './wails-mock.js'

// Keep only the mock Go settings across reloads, like two launches of the app.
async function startWithNotes(page, version, lastSeen = '', markResult = null) {
  await installWailsMock(page)
  await page.addInitScript(({ version, lastSeen, markResult }) => {
    const saved = () => JSON.parse(sessionStorage.getItem('mockSettings') || 'null') || { last_seen_version: lastSeen }
    window.__marks = []
    window.__releaseRequests = 0
    window.go.main.App = new Proxy(window.go.main.App, { get(target, method) {
      if (method === 'GetSettings') return async () => ({ ...await target.GetSettings(), ...saved() })
      if (method === 'GetAppVersion') return async () => {
        window.__versionRead = true
        return sessionStorage.getItem('version') || version
      }
      if (method === 'GetReleaseNotes') return async () => {
        window.__releaseRequests++
        return { found: true, body: sessionStorage.getItem('remoteNotes') || ' ' }
      }
      if (method === 'MarkVersionSeen') return async value => {
        window.__marks.push(value)
        if (markResult) return markResult
        const key = value.trim().replace(/^v/i, '')
        const settings = saved()
        settings.last_seen_version = value
        settings.opened_release_notes = { ...settings.opened_release_notes, [key]: true }
        sessionStorage.setItem('mockSettings', JSON.stringify(settings))
        return { success: true }
      }
      return target[method]
    } })
  }, { version, lastSeen, markResult })
  await page.goto('/')
}

async function expectNoPopup(page) {
  await page.waitForFunction(() => window.__versionRead)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(page.locator('.wn-overlay')).toHaveCount(0)
  expect(await page.evaluate(() => window.__marks)).toEqual([])
}

test('tagged build recognises the unprefixed marker saved by the previous app', async ({ page }) => {
  await startWithNotes(page, 'v0.9.0', '0.9.0')
  await expectNoPopup(page)
})

test('another process opening the same notes during startup suppresses the duplicate', async ({ page }) => {
  await startWithNotes(page, 'v0.9.0', '', { success: true, code: 'already_seen' })
  await page.waitForFunction(() => window.__marks.length === 1)
  await expect(page.locator('.wn-overlay')).toHaveCount(0)
  await page.locator('.btn-settings').click()
  await page.getByRole('button', { name: '查看新功能' }).click()
  await expect(page.locator('.wn-version')).toHaveText('v0.9.0')
})

test('a failed shared settings write falls back to this WebView for the same version', async ({ page }) => {
  await startWithNotes(page, 'v0.9.0', '', { success: false, message: 'busy' })
  await expect(page.locator('.wn-version')).toHaveText('v0.9.0')
  await page.reload()
  await expectNoPopup(page)
  await page.evaluate(() => sessionStorage.setItem('version', 'v0.9.0-local.extra'))
  await page.reload()
  await expect(page.locator('.wn-version')).toHaveText('v0.9.0-local.extra')
})

test('first-run wizard takes priority; manually viewing the notes also counts as opened', async ({ page }) => {
  await installWailsMock(page, { connections: [] })
  await page.addInitScript(() => {
    window.__marks = []
    window.go.main.App = new Proxy(window.go.main.App, { get(target, method) {
      if (method === 'GetSettings') return async () => ({ ...await target.GetSettings(), onboarding_done: false })
      if (method === 'GetAppVersion') return async () => 'v0.9.0'
      if (method === 'MarkVersionSeen') return async value => { window.__marks.push(value); return { success: true } }
      return target[method]
    } })
  })
  await page.goto('/')
  await page.locator('.welcome-btn.ghost').click()
  await expect(page.locator('.wn-overlay')).toHaveCount(0)
  expect(await page.evaluate(() => window.__marks)).toEqual([])
  await page.locator('.btn-settings').click()
  await page.getByRole('button', { name: '查看新功能' }).click()
  await expect(page.locator('.wn-version')).toHaveText('v0.9.0')
  expect(await page.evaluate(() => window.__marks)).toEqual(['v0.9.0'])
})

test('opening is remembered even if the app exits with the notes still open', async ({ page }) => {
  await startWithNotes(page, 'v0.9.0')
  await expect(page.locator('.wn-version')).toHaveText('v0.9.0')
  await expect(page.locator('.wn-notes')).toContainText('折叠侧栏')
  await page.reload()
  await expectNoPopup(page)
  await page.locator('.btn-settings').click()
  await page.getByRole('button', { name: '查看新功能' }).click()
  await expect(page.locator('.wn-notes')).toContainText('折叠侧栏')
  expect(await page.evaluate(() => window.__marks)).toEqual([])
})

test('tag prefix, local builds and returning to a previously opened version', async ({ page }) => {
  await startWithNotes(page, 'v0.9.0')
  await page.locator('.wn-btn.primary').click()
  await page.reload()
  await expectNoPopup(page)
  for (const build of ['0.9.0-local.1', '0.9.0-local.2']) {
    await page.evaluate(build => sessionStorage.setItem('version', build), build)
    await page.reload()
    await expect(page.locator('.wn-version')).toHaveText(`v${build}`)
    await page.keyboard.press('Escape')
    await expect(page.locator('.wn-overlay')).toHaveCount(0)
    expect(await page.evaluate(() => window.__marks)).toHaveLength(1)
  }
  await page.evaluate(() => sessionStorage.setItem('version', ' V0.9.0 '))
  await page.reload()
  await expectNoPopup(page)
})

test('empty release notes do not consume the first opening; remote version has one v prefix', async ({ page }) => {
  await startWithNotes(page, 'v9.9.9')
  await page.waitForFunction(() => window.__releaseRequests === 1)
  await expectNoPopup(page)
  await page.evaluate(() => sessionStorage.setItem('remoteNotes', 'Updated features'))
  await page.reload()
  await expect(page.locator('.wn-notes')).toHaveText('Updated features')
  await expect(page.locator('.wn-version')).toHaveText('v9.9.9')
  await page.reload()
  await expectNoPopup(page)
  expect(await page.evaluate(() => window.__releaseRequests)).toBe(0)
})

for (const language of ['zh', 'en']) {
  test(`installed release notes are offline, localized and reopenable (${language})`, async ({ page }) => {
    await installWailsMock(page)
    await page.addInitScript(({ language }) => {
      const app = window.go.main.App
      window.__notesRequests = 0
      window.go.main.App = new Proxy(app, { get(target, method) {
        if (method === 'GetSettings') return async () => ({ ...await target.GetSettings(), language, last_seen_version: '0.8.2' })
        if (method === 'GetAppVersion') return async () => '0.8.2'
        if (method === 'GetReleaseNotes') return async () => { window.__notesRequests++; throw new Error('offline') }
        return target[method]
      } })
    }, { language })
    await page.goto('/')
    await page.locator('.btn-settings').click()
    const open = page.getByRole('button', { name: language === 'zh' ? '查看新功能' : 'View new features' })
    await open.click()
    await expect(page.locator('.wn-version')).toHaveText('v0.8.2')
    await expect(page.locator('.wn-notes')).toContainText('SSH')
    await expect(page.locator('.wn-notes')).not.toContainText(language === 'zh' ? '网页跳转' : '/releases/latest')
    const other = language === 'zh' ? 'en' : 'zh'
    await page.evaluate(async other => {
      const { setLanguage } = await import('/src/i18n/index.js')
      setLanguage(other)
    }, other)
    const body = await page.locator('.wn-notes').innerText()
    expect(/[\u4e00-\u9fff]/.test(body)).toBe(other === 'zh')
    await page.keyboard.press('Escape')
    await expect(page.locator('.settings-panel')).toBeVisible()
    await page.getByRole('button', { name: other === 'zh' ? '查看新功能' : 'View new features' }).click()
    await expect(page.locator('.wn-notes')).toBeVisible()
    expect(await page.evaluate(() => window.__notesRequests)).toBe(0)
  })
}

test('unknown installed versions never display pending changes', async ({ page }) => {
  await installWailsMock(page)
  await page.goto('/')
  await page.evaluate(() => {
    window.go.main.App = new Proxy(window.go.main.App, { get(target, method) {
      if (method === 'GetAppVersion') return async () => '9.9.9'
      return target[method]
    } })
  })
  await page.locator('.btn-settings').click()
  await page.getByRole('button', { name: '查看新功能' }).click()
  await expect(page.locator('.wn-version')).toHaveText('v9.9.9')
  await expect(page.locator('.wn-notes')).toContainText('暂无内置更新说明')
  await expect(page.locator('.wn-notes')).not.toContainText('302')
})
