import { test, expect } from '@playwright/test'
import { installWailsMock } from './wails-mock.js'

async function openBatch(page, action, count = 3, production = false) {
  await installWailsMock(page)
  await page.goto('/')
  await page.evaluate(count => {
    window.names = Array.from({ length: count }, (_, i) => `demo:${String(i + 1).padStart(3, '0')}`)
    window.checks = []
    window.writes = []
    window.ttls = {}
    window.scans = 0
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.clip = text } } })
    window.go.main.App = new Proxy(window.go.main.App, { get(target, method) {
      if (method === 'ScanKeys') return async () => {
        window.scans++
        return { keys: window.names.map(name => ({ name, type: 'string', ttl: 45 })) }
      }
      if (method === 'PreviewBatchKeys') return async (...args) => {
        window.checks.push(args)
        return window.preview || { rows: args[1].map(key => ({ key, ttl: window.ttls[key] ?? 45 })) }
      }
      if (['BatchDeleteKeys', 'BatchSetKeysTTL'].includes(method)) return async (...args) => {
        window.writes.push([method, ...args])
        if (window.wait) await new Promise(resolve => { window.resume = resolve })
        if (window.lost) throw new Error('lost reply')
        const outcomes = args[1].map(key => ({ key, status: 'success', ...window.batchReplies?.[key] }))
        const done = outcomes.filter(row => row.status === 'success').map(row => row.key)
        if (method === 'BatchDeleteKeys') window.names = window.names.filter(name => !done.includes(name))
        return { success: !outcomes.some(row => row.status === 'failed'), affected: done.length, outcomes }
      }
      return target[method]
    } })
  }, count)
  await page.locator('.conn-item .conn-main').first().click()
  await page.locator('.tree-bulk-btn[title="展开全部"]').click()
  await page.locator('.tree-bulk-btn[title="多选模式"]').click()
  await page.locator('.tree-scroll .dir-row').first().click()
  await page.evaluate(async production => {
    const { useConnectionsStore } = await import('/src/stores/connections.js')
    const cfg = useConnectionsStore().connections[0]
    cfg.updated_at = '2026-12-28T12:00:00Z'
    if (production) cfg.environment = 'production'
  }, production)
  await page.locator('.batch-btn').filter({ hasText: action === 'delete' ? '删除' : 'TTL' }).click()
  const dialog = page.getByRole('dialog', { name: /批量/ })
  await expect(dialog).toBeVisible()
  return dialog
}

const check = dialog => dialog.getByRole('button', { name: '检查并预览' }).click()
const writes = page => page.evaluate(() => window.writes)

async function expectToggleReleased(toggle) {
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  expect(await toggle.evaluate(button => ({
    focused: document.activeElement === button,
    focusVisible: button.matches(':focus-visible'),
    outline: getComputedStyle(button).outlineStyle,
  }))).toEqual({ focused: false, focusVisible: false, outline: 'none' })
}

test('delete checks TTL only, shows missing keys, cancels without writes and keeps the selection', async ({ page }) => {
  const dialog = await openBatch(page, 'delete')
  await page.evaluate(() => { window.ttls = { 'demo:001': -2, 'demo:002': -1 } })
  await expect(dialog.locator('.execute')).toHaveCount(0)
  await check(dialog)
  await expect(dialog.locator('.execute')).toHaveText('确认删除 2 项')
  await expect(dialog.locator('tbody tr').first()).toContainText('原 Key 不存在')
  await dialog.getByLabel('仅显示异常项').check()
  await expect(dialog.locator('tbody tr')).toHaveCount(1)
  await page.mouse.click(10, 200)
  await page.keyboard.press('Escape')
  await expect(dialog.getByLabel('仅显示异常项')).toBeChecked()
  await expect(dialog.locator('tbody tr')).toHaveCount(1)
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.batch-btn').filter({ hasText: '删除' })).toBeFocused()
  await expect(page.locator('.tree-scroll .leaf-row .leaf-check:checked')).toHaveCount(3)
  expect(await writes(page)).toEqual([])
})

test('delete reports partial results, refreshes the tree and rechecks only the failed key', async ({ page }) => {
  const dialog = await openBatch(page, 'delete', 4)
  const scans = await page.evaluate(() => {
    window.ttls['demo:004'] = -2
    window.batchReplies = { 'demo:002': { status: 'failed', code: 'permission_denied' }, 'demo:003': { status: 'skipped', code: 'missing' } }
    return window.scans
  })
  await check(dialog)
  await dialog.getByRole('button', { name: '确认删除 3 项' }).click()
  for (const text of ['成功 1', '跳过 2', '失败 1']) await expect(dialog.getByRole('button', { name: text })).toBeVisible()
  await dialog.getByRole('button', { name: '失败 1' }).click()
  await page.mouse.click(12, 250)
  await page.keyboard.press('Escape')
  await expect(dialog.locator('tbody tr')).toHaveCount(1)
  await expect(dialog.locator('tbody tr')).toContainText('demo:002')
  expect(await page.evaluate(() => window.scans)).toBeGreaterThan(scans)
  await expect(page.locator('.tree-scroll [title="demo:001"]')).toHaveCount(0)
  await dialog.getByRole('button', { name: '复制失败清单' }).click()
  expect(await page.evaluate(() => JSON.parse(window.clip).map(row => row.key))).toEqual(['demo:002'])
  await page.evaluate(() => { window.batchReplies = {} })
  await dialog.getByRole('button', { name: '重新检查失败项' }).click()
  expect(await page.evaluate(() => window.checks.at(-1))).toEqual(['conn-dev', ['demo:002'], 0, '2026-12-28T12:00:00Z'])
  expect(await writes(page)).toHaveLength(1)
  await dialog.getByRole('button', { name: '确认删除 1 项' }).click()
  await expect(dialog.getByRole('button', { name: '成功 2' })).toBeVisible()
  expect((await writes(page)).map(args => args[2])).toEqual([['demo:001', 'demo:002', 'demo:003'], ['demo:002']])
})

test('production delete needs typed DELETE after preview and cancels without writing', async ({ page }) => {
  const dialog = await openBatch(page, 'delete', 2, true)
  await check(dialog)
  await dialog.locator('.execute').click()
  const prompt = page.getByRole('alertdialog')
  await prompt.locator('input').fill('CONFIRM')
  await expect(prompt.locator('.confirmation-accept')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(prompt).toHaveCount(0)
  await expect(dialog.locator('.execute')).toBeEnabled()
  expect(await writes(page)).toEqual([])
  await dialog.locator('.execute').click()
  await prompt.locator('input').fill('DELETE')
  await prompt.locator('.confirmation-accept').click()
  await expect(dialog.getByRole('button', { name: '成功 2' })).toBeVisible()
  expect(await writes(page)).toEqual([['BatchDeleteKeys', 'conn-dev', ['demo:001', 'demo:002'], 0, '2026-12-28T12:00:00Z']])
})

test('TTL edit invalidates the preview, permanent skips persistent and missing keys', async ({ page }) => {
  const dialog = await openBatch(page, 'ttl')
  await page.evaluate(() => { window.ttls = { 'demo:001': -2, 'demo:002': -1 } })
  await dialog.getByText('5分', { exact: true }).click()
  await check(dialog)
  await expect(dialog).toContainText('目标 TTL：300 s')
  await expect(dialog.locator('.execute')).toHaveText('执行 2 项')
  await dialog.getByRole('button', { name: '修改 TTL' }).click()
  await expect(dialog.locator('.execute')).toHaveCount(0)
  await dialog.getByRole('button', { name: '永久有效' }).click()
  await check(dialog)
  await expect(dialog).toContainText('已是永久有效')
  await expect(dialog.locator('.execute')).toHaveText('执行 1 项')
  expect(await writes(page)).toEqual([])
  await dialog.locator('.execute').click()
  await expect(dialog.getByRole('button', { name: '跳过 2' })).toBeVisible()
  expect(await writes(page)).toEqual([['BatchSetKeysTTL', 'conn-dev', ['demo:003'], -1, 0, '2026-12-28T12:00:00Z']])
})

test('TTL failure recheck preserves the approved duration and excludes confirmed changes', async ({ page }) => {
  const dialog = await openBatch(page, 'ttl')
  await page.evaluate(() => { window.batchReplies = { 'demo:003': { status: 'failed', code: 'permission_denied' } } })
  await dialog.getByText('5分', { exact: true }).click()
  await check(dialog)
  await dialog.locator('.execute').click()
  await dialog.getByRole('button', { name: '重新检查失败项' }).click()
  await expect(dialog).toContainText('目标 TTL：300 s')
  await expect(dialog.getByRole('button', { name: '修改 TTL' })).toHaveCount(0)
  await page.evaluate(() => { window.batchReplies = {} })
  await dialog.locator('.execute').click()
  await expect(dialog.getByRole('button', { name: '成功 3' })).toBeVisible()
  expect((await writes(page)).map(args => args.slice(2, 4))).toEqual([[['demo:001', 'demo:002', 'demo:003'], 300], [['demo:003'], 300]])
})

test('incomplete preview, all skipped and policy changes cannot authorize deletion', async ({ page }) => {
  const dialog = await openBatch(page, 'delete', 2)
  await page.evaluate(() => { window.preview = { rows: [{ key: 'demo:001', ttl: 60 }] } })
  await check(dialog)
  await expect(dialog.getByRole('alert')).toContainText('检查未完成')
  await expect(dialog.locator('.execute')).toHaveCount(0)
  await page.evaluate(() => { window.preview = null; window.ttls = { 'demo:001': -2, 'demo:002': -2 } })
  await check(dialog)
  await expect(dialog.locator('.execute')).toBeDisabled()
  await page.evaluate(() => { window.ttls = {} })
  await check(dialog)
  await expect(dialog.locator('.execute')).toBeEnabled()
  await page.evaluate(async () => {
    const { useConnectionsStore } = await import('/src/stores/connections.js')
    useConnectionsStore().connections[0].updated_at = 'changed'
  })
  await expect(dialog.locator('.execute')).toHaveCount(0)
  await expect(dialog.getByRole('alert')).toContainText('已变化')
  expect(await writes(page)).toEqual([])
})

test('stopping TTL waits for 200 responses, keeps 5 unsubmitted', async ({ page }) => {
  const dialog = await openBatch(page, 'ttl', 205)
  await page.evaluate(() => { window.wait = true })
  await check(dialog)
  await dialog.locator('.execute').click()
  await dialog.getByRole('button', { name: '停止后续批次' }).click()
  await expect(dialog.getByRole('button', { name: /等待当前批次/ })).toBeDisabled()
  await page.evaluate(() => window.resume())
  await expect(dialog.getByRole('button', { name: '成功 200' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: '未执行 5' })).toBeVisible()
  expect((await writes(page)).map(args => args[2].length)).toEqual([200])
})

test('lost deletion response blocks connection writes and never resubmits', async ({ page }) => {
  const dialog = await openBatch(page, 'delete', 205)
  await page.evaluate(() => { window.lost = true })
  await check(dialog)
  await dialog.locator('.execute').click()
  await expect(dialog.getByRole('button', { name: '结果未知 200' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: '未执行 5' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: '重新检查失败项' })).toHaveCount(0)
  await expect(page.locator('.write-warning')).toBeVisible()
  expect((await writes(page)).map(args => args[2].length)).toEqual([200])
})

test('date uses a calendar and the three clock inputs preserve seconds through preview, outside clicks and editing', async ({ page }) => {
  const dialog = await openBatch(page, 'ttl')
  await page.clock.setFixedTime(new Date(2032, 1, 29, 10, 0, 0))
  await dialog.getByText('指定时间', { exact: true }).click()
  await expect(dialog.locator('[type=datetime-local]')).toHaveCount(0)
  await dialog.locator('input[type=date]').fill('2032-02-29')
  const fields = dialog.locator('.clock-fields input[type=text]')
  await expect(fields).toHaveCount(3)
  await fields.first().click()
  await page.keyboard.type('100137')
  await expect(fields.nth(2)).toHaveValue('37')
  await page.mouse.click(20, 300)
  await page.keyboard.press('Escape')
  await expect(fields.nth(0)).toHaveValue('10')
  await expect(fields.nth(1)).toHaveValue('01')
  await check(dialog)
  await expect(dialog).toContainText('目标 TTL：2032-02-29 10:01:37')
  await dialog.getByRole('button', { name: '修改 TTL' }).click()
  await expect(fields.nth(2)).toHaveValue('37')
  await fields.nth(2).fill('60')
  await check(dialog)
  await expect(dialog.getByRole('alert')).toBeVisible()
  expect(await page.evaluate(() => window.checks.length)).toBe(1)
  await fields.nth(2).fill('5')
  await check(dialog)
  await expect(dialog).toContainText('目标 TTL：2032-02-29 10:01:05')
  expect(await writes(page)).toEqual([])
  await dialog.locator('.execute').click()
  await expect(dialog.getByRole('button', { name: '成功 3' })).toBeVisible()
  expect((await writes(page)).map(args => args[3])).toEqual([65])
})

test('Escape exits multi-select with zero or checked keys, clears the range anchor and never writes', async ({ page }) => {
  await installWailsMock(page, { keyCount: 5 })
  await page.goto('/')
  await page.evaluate(() => {
    window.writes = []
    window.go.main.App = new Proxy(window.go.main.App, { get(target, method) {
      if (method.startsWith('Batch')) return async (...args) => { window.writes.push([method, ...args]) }
      return target[method]
    } })
  })
  await page.locator('.conn-item .conn-main').first().click()
  await page.locator('.tree-bulk-btn[title="展开全部"]').click()
  const toggle = page.locator('.tree-bulk-btn[title="多选模式"]')
  const bar = page.locator('.batch-info')
  await toggle.click()
  await expect(bar).toHaveText('已选 0 个')
  await page.keyboard.press('Escape')
  await expect(bar).toHaveCount(0)
  await expect(toggle).not.toHaveClass(/active/)
  await expectToggleReleased(toggle)
  // A later keyboard visit should still have its normal, visible focus ring.
  await page.locator('.tree-bulk-btn[title="折叠全部"]').press('Shift+Tab')
  await expect(toggle).toBeFocused()
  await expect(toggle).toHaveCSS('outline-style', 'solid')
  await toggle.click()
  const box = page.locator('.tree-scroll .leaf-row .leaf-check').first()
  await box.check()
  await expect(bar).toHaveText('已选 1 个')
  await box.press('Escape')
  await expect(page.locator('.tree-scroll .leaf-check')).toHaveCount(0)
  await expect(bar).toHaveCount(0)
  await expectToggleReleased(toggle)
  await page.keyboard.press('Escape')
  expect(await page.evaluate(async () => {
    const { useWorkspaceStore } = await import('/src/stores/workspace.js')
    const { selectionMode, selectedKeys, selectionAnchor } = useWorkspaceStore()
    return { selectionMode, selectedKeys, selectionAnchor }
  })).toEqual({ selectionMode: false, selectedKeys: [], selectionAnchor: null })
  await toggle.click()
  await expect(bar).toHaveText('已选 0 个')
  expect(await writes(page)).toEqual([])
})

test('Escape closes the More menu first, then exits multi-select on a separate press', async ({ page }) => {
  const dialog = await openBatch(page, 'delete')
  await dialog.getByRole('button', { name: '取消' }).click()
  const trigger = page.locator('.batch-btn').filter({ hasText: '⋯' })
  const menu = page.locator('.more-menu')
  await trigger.click()
  await expect(menu).toBeVisible()
  await expect(menu.locator('.more-title, .menu-close')).toHaveCount(0)
  await expect(menu.locator('.more-item').first()).toHaveText('改前缀')
  await page.mouse.click(10, 200)
  await expect(menu).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(menu).toBeVisible()
  await page.keyboard.press('Tab')
  await page.keyboard.down('Escape')
  await expect(menu).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await page.keyboard.down('Escape') // Auto-repeat while the same physical key is held.
  await page.keyboard.up('Escape')
  await expect(page.locator('.batch-info')).toHaveText('已选 3 个')
  await page.keyboard.press('Escape')
  await expect(page.locator('.batch-info')).toHaveCount(0)
  await expectToggleReleased(page.locator('.tree-bulk-btn[title="多选模式"]'))
  expect(await writes(page)).toEqual([])
})

test('Escape respects typing and open overlays before exiting multi-select', async ({ page }) => {
  const dialog = await openBatch(page, 'ttl')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(page.locator('.prefix-mask')).toHaveCount(0)
  const bar = page.locator('.batch-info')
  await page.locator('.key-search-bar input[type=text]').press('Escape')
  await expect(bar).toHaveText('已选 3 个')
  await page.locator('.tree-scroll').focus()
  await page.keyboard.press('Meta+k')
  await expect(page.locator('.cmdk-input')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.cmdk-input')).toHaveCount(0)
  await expect(bar).toHaveText('已选 3 个')
  await page.locator('.tree-scroll').press('Escape')
  await expect(bar).toHaveCount(0)
  await expect(page.locator('.tree-scroll')).toBeFocused()
  expect(await writes(page)).toEqual([])
})

test('the copy destination panel keeps its close button, selection and outside-click protection', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const dialog = await openBatch(page, 'delete')
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(dialog).toHaveCount(0)
  const trigger = page.locator('.batch-btn').filter({ hasText: '⋯' })
  await trigger.click()
  const menu = page.locator('.more-menu:not([inert])')
  await menu.getByRole('button', { name: /复制到其他连接/ }).click()
  await expect(menu).toContainText('选择目标连接')
  await page.mouse.click(10, 200)
  await page.keyboard.press('Escape')
  await expect(menu).toContainText('选择目标连接')
  await menu.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(page.locator('.more-menu')).toHaveCount(0)
  await expect(trigger).toBeFocused()
  await expect(page.locator('.tree-scroll .leaf-row .leaf-check:checked')).toHaveCount(3)
  await expect(page.locator('.batch-info')).toHaveText('已选 3 个')
  expect(await writes(page)).toEqual([])
})

test('open and close animate the batch panel and prevent interaction during exit', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.addInitScript(() => {
    window.motion = []
    document.addEventListener('transitionrun', event => {
      if (!event.target.matches('.prefix-mask, .prefix-dialog')) return
      const mask = event.target.closest('.prefix-mask')
      window.motion.push([event.propertyName, mask.classList.contains('batch-layer-leave-active'), mask.querySelector('[role=dialog]').inert])
    })
  })
  const dialog = await openBatch(page, 'ttl')
  await expect.poll(() => page.evaluate(() => window.motion)).toContainEqual(['transform', false, false])
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(page.locator('.prefix-mask')).toHaveCount(0)
  const motion = await page.evaluate(() => window.motion)
  expect(motion).toContainEqual(['opacity', true, true])
  expect(motion).toContainEqual(['transform', true, true])
  expect(await writes(page)).toEqual([])
})
