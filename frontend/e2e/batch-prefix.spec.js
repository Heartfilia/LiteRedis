import { test, expect } from '@playwright/test'
import { installWailsMock } from './wails-mock.js'

async function openPrefix(page, keys, { selectFolder = false } = {}) {
  await installWailsMock(page)
  await page.goto('/')
  await page.evaluate(names => {
    window.renames = []
    window.previews = []
    window.go.main.App = new Proxy(window.go.main.App, { get(target, method) {
      if (method === 'PreviewRenamePrefix') return async (...args) => {
        window.previews.push(args)
        if (window.deferPreview) return new Promise(resolve => { window.finishPreview = resolve })
        if (window.previewResult) return window.previewResult
        const [, keys, from, to] = args
        return { rows: keys.map(key => {
          if (!key.startsWith(from)) return { key, target: '', status: 'unmatched' }
          const destination = to + key.slice(from.length)
          const status = !names.includes(key) || key === window.missing ? 'missing' : names.includes(destination) || destination === window.conflict ? 'conflict' : 'ready'
          return { key, target: destination, status }
        }) }
      }
      if (method === 'ScanKeys') return async () => ({ keys: (window.currentNames || names).map(name => ({ name, type: 'string', ttl: -1 })) })
      if (method === 'BatchRenamePrefix') return async (...args) => {
        window.renames.push(args)
        if (window.delayRename) await new Promise(resolve => { window.finishRename = resolve })
        return window.renameResult || { success: true, affected: args[1].length, outcomes: args[1].map(key => ({ key, status: 'success' })) }
      }
      return target[method]
    } })
  }, keys)
  await page.locator('.conn-item .conn-main').first().click()
  await page.locator('.tree-bulk-btn[title="展开全部"]').click()
  await page.locator('.tree-bulk-btn[title="多选模式"]').click()
  if (selectFolder) {
    await page.locator('.tree-scroll .dir-row').first().click()
  } else {
    const rows = page.locator('.tree-scroll .leaf-row')
    await expect(rows).toHaveCount(keys.length)
    for (const row of await rows.all()) await row.click()
  }
  await page.locator('.batch-btn').filter({ hasText: '⋯' }).click()
  await page.getByRole('button', { name: '改前缀', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '批量修改前缀' })
  await expect(dialog).toBeVisible({ timeout: 2000 })
  return dialog
}

const checkButton = dialog => dialog.getByRole('button', { name: '检查并预览', exact: true })
const executeButton = dialog => dialog.getByRole('button', { name: /^执行 \d+ 项$/ })

test('stopping waits for the submitted batch and shows unsent keys separately', async ({ page }) => {
  const names = Array.from({ length: 205 }, (_, i) => `old:${String(i).padStart(3, '0')}`)
  const dialog = await openPrefix(page, names, { selectFolder: true })
  await page.evaluate(() => { window.delayRename = true })
  await dialog.getByLabel('新前缀').fill('new:')
  await checkButton(dialog).click()
  await expect(executeButton(dialog)).toHaveText('执行 205 项')
  await executeButton(dialog).click()
  await expect(dialog.getByRole('progressbar')).toHaveAttribute('max', '205')
  await dialog.getByRole('button', { name: '停止后续批次' }).click()
  await expect(dialog.getByRole('button', { name: /等待当前批次/ })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  await page.evaluate(() => { window.delayRename = false; window.finishRename() })
  const report = page.getByRole('dialog', { name: /执行结果/ })
  await expect(report.getByRole('button', { name: '成功 200' })).toBeVisible()
  await report.getByRole('button', { name: '下一页' }).click()
  await report.getByRole('button', { name: '未执行 5' }).click()
  await expect(report.locator('tbody tr')).toHaveCount(5)
  await expect(report.locator('tbody tr').first()).toContainText('old:200')
  await expect(report.getByRole('button', { name: '重新检查失败项' })).toHaveCount(0)
  expect(await page.evaluate(() => window.renames.map(args => args[1].length))).toEqual([200])
})

test('report keeps skipped rows, copies failures and rechecks only confirmed failures before another execution', async ({ page }) => {
  const dialog = await openPrefix(page, ['old:a', 'old:b', 'old:c', 'old:d'])
  await page.evaluate(() => {
    window.conflict = 'new:d'
    window.renameResult = { success: false, affected: 1, code: 'permission_denied', outcomes: [
      { key: 'old:a', status: 'success' }, { key: 'old:b', status: 'failed', code: 'permission_denied' },
      { key: 'old:c', status: 'skipped', code: 'conflict' },
    ] }
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.clip = text } } })
  })
  await dialog.getByLabel('新前缀').fill('new:')
  await checkButton(dialog).click()
  await executeButton(dialog).click()
  const report = page.getByRole('dialog', { name: /执行结果/ })
  await expect(report).toBeVisible({ timeout: 2000 })
  await expect(report.locator('tbody tr')).toHaveCount(4)
  await report.getByRole('button', { name: '失败 1', exact: true }).click()
  await expect(report.locator('tbody tr')).toHaveCount(1)
  await expect(report.locator('tbody tr')).toContainText('权限不足')
  await report.getByRole('button', { name: '复制失败清单' }).click()
  await expect.poll(() => page.evaluate(() => JSON.parse(window.clip).map(row => row.key))).toEqual(['old:b'])
  await page.evaluate(() => { window.renameResult = null })
  await report.getByRole('button', { name: '重新检查失败项' }).click()
  await expect(executeButton(dialog)).toHaveText('执行 1 项')
  expect(await page.evaluate(() => [window.previews.at(-1)[1], window.renames.length])).toEqual([['old:b'], 1])
  await executeButton(dialog).click()
  await expect(report.getByRole('button', { name: '成功 2', exact: true })).toBeVisible()
  await expect(report.getByRole('button', { name: '跳过 2', exact: true })).toBeVisible()
  expect(await page.evaluate(() => window.renames.map(args => args[1]))).toEqual([['old:a', 'old:b', 'old:c'], ['old:b']])
})

test('检查并预览 reads without writing, shows exceptions and submits only reviewed keys', async ({ page }) => {
  const dialog = await openPrefix(page, ['old:a', 'old:b', 'old:c', 'zzz:d'])
  await page.evaluate(() => { window.missing = 'old:c'; window.conflict = 'new:b' })
  await dialog.getByRole('button', { name: '替换前缀' }).click()
  await dialog.getByLabel('原前缀').fill('old:')
  await dialog.getByLabel('新前缀').fill('new:')
  await expect(checkButton(dialog)).toBeVisible({ timeout: 2000 })
  await checkButton(dialog).click()
  await expect(dialog.getByRole('row').filter({ hasText: 'old:a' })).toContainText('可执行')
  await expect(dialog.getByRole('row').filter({ hasText: 'old:b' })).toContainText('目标已存在')
  await expect(dialog.getByRole('row').filter({ hasText: 'old:c' })).toContainText('原 Key 不存在')
  await expect(dialog.getByRole('row').filter({ hasText: 'zzz:d' })).toContainText('前缀不匹配')
  await dialog.getByLabel('仅显示异常项').check()
  await expect(dialog.getByRole('row').filter({ hasText: 'old:a' })).toHaveCount(0)
  await expect(executeButton(dialog)).toHaveText('执行 1 项')
  expect(await page.evaluate(() => [window.previews.length, window.renames])).toEqual([1, []])
  await executeButton(dialog).click()
  await expect(page.getByRole('button', { name: '跳过 3', exact: true })).toBeVisible()
  expect(await page.evaluate(() => window.renames)).toEqual([['conn-dev', ['old:a'], 'old:', 'new:', 'replace', 0, '']])
})

test('unrelated keys open an editable prefix dialog and cancel without writes', async ({ page }) => {
  const dialog = await openPrefix(page, ['order:1', 'user:2'])
  await expect(page.getByText('前缀不能为空')).toHaveCount(0)
  await expect(dialog.getByLabel('新前缀')).toBeFocused()
  await expect(checkButton(dialog)).toBeDisabled()
  await expect(executeButton(dialog)).toHaveCount(0)
  await dialog.getByLabel('新前缀').fill('test:')
  await expect(dialog).toContainText('test:order:1')
  await expect(dialog).toContainText('test:user:2')
  await dialog.getByLabel('新前缀').press('Enter')
  await expect(checkButton(dialog)).toBeFocused()
  await page.mouse.click(10, 220)
  await page.keyboard.press('Escape')
  await expect(dialog.getByLabel('新前缀')).toHaveValue('test:')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await expect(page.locator('.tree-scroll .leaf-row .leaf-check:checked')).toHaveCount(2)
  expect(await page.evaluate(() => window.renames)).toEqual([])
})

test('a common prefix is suggested, editable, and only matching keys are submitted once', async ({ page }) => {
  const dialog = await openPrefix(page, ['user:100', 'user:200'])
  await expect(dialog.getByLabel('原前缀')).toHaveValue('user:')
  const submit = checkButton(dialog)
  await dialog.getByLabel('新前缀').fill('user:')
  await expect(submit).toBeDisabled()
  await dialog.getByLabel('新前缀').fill('client:')
  await expect(dialog).toContainText('client:200')
  await dialog.getByLabel('原前缀').fill('other:')
  await expect(submit).toBeDisabled()
  await dialog.getByLabel('原前缀').fill('user:1')
  await expect(dialog).toContainText('匹配 1 / 2')
  await expect(dialog).toContainText('client:00')
  expect(await page.evaluate(() => window.renames)).toEqual([])
  await submit.click()
  await executeButton(dialog).click()
  await expect(page.getByRole('button', { name: '成功 1', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '完成', exact: true }).click()
  await expect(page.locator('.prefix-mask')).toHaveCount(0)
  expect(await page.evaluate(() => window.renames)).toEqual([['conn-dev', ['user:100'], 'user:1', 'client:', 'replace', 0, '']])
})

test('add mode keeps complete original names and reports skipped targets', async ({ page }) => {
  const dialog = await openPrefix(page, ['orders:1', 'users:2'])
  await page.evaluate(() => { window.renameResult = { success: true, affected: 1, failed: 1, outcomes: [
    { key: 'orders:1', status: 'success' }, { key: 'users:2', status: 'skipped', code: 'conflict' },
  ] } })
  await dialog.getByLabel('新前缀').fill('new:')
  await checkButton(dialog).click()
  await executeButton(dialog).click()
  await expect(page.getByRole('row').filter({ hasText: 'users:2' })).toContainText('目标已存在')
  await expect(page.getByRole('row').filter({ hasText: 'orders:1' })).toContainText('成功')
  expect(await page.evaluate(() => window.renames)).toEqual([['conn-dev', ['orders:1', 'users:2'], '', 'new:', 'add', 0, '']])
})

test('confirmed changes appear even when the batch reports an error for the remaining keys', async ({ page }) => {
  const dialog = await openPrefix(page, ['user:a', 'user:b'])
  await page.evaluate(() => {
    window.currentNames = ['client:a', 'user:b']
    window.renameResult = { success: false, affected: 1, failed: 1, code: 'permission_denied', outcomes: [
      { key: 'user:a', status: 'success' }, { key: 'user:b', status: 'failed', code: 'permission_denied' },
    ] }
  })
  await dialog.getByLabel('新前缀').fill('client:')
  await checkButton(dialog).click()
  await executeButton(dialog).click()
  await expect(page.locator('.tree-scroll [title="client:a"]')).toBeVisible({ timeout: 2000 })
  await expect(page.locator('.tree-scroll [title="user:a"]')).toHaveCount(0)
  await expect(page.locator('.tree-scroll [title="user:b"]')).toBeVisible()
  await expect(page.getByRole('row').filter({ hasText: 'user:b' })).toContainText('权限不足')
  await page.evaluate(async () => {
    const { useConnectionsStore } = await import('/src/stores/connections.js')
    useConnectionsStore().connections[0].read_only = true
  })
  await expect(page.getByRole('button', { name: '重新检查失败项' })).toBeDisabled()
  expect(await page.evaluate(() => window.renames.length)).toBe(1)
})

test('a selection without a common prefix supports manual replacement and rejects stale input', async ({ page }) => {
  const dialog = await openPrefix(page, ['order:1', 'user:2'])
  await dialog.getByRole('button', { name: '替换前缀' }).click()
  const original = dialog.getByLabel('原前缀')
  await expect(original).toBeFocused()
  await dialog.getByLabel('新前缀').fill('team:')
  const submit = checkButton(dialog)
  await expect(submit).toBeDisabled()
  await original.fill('user:')
  await expect(dialog).toContainText('team:2')
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect(executeButton(dialog)).toBeEnabled()
  await page.evaluate(async () => {
    const { useConnectionsStore } = await import('/src/stores/connections.js')
    useConnectionsStore().connections[0].read_only = true
  })
  await expect(submit).toBeDisabled()
  await expect(executeButton(dialog)).toHaveCount(0)
  await expect(dialog.getByRole('alert')).toContainText('已变化')
  expect(await page.evaluate(() => window.renames)).toEqual([])
})

test('production confirmation can be cancelled without losing the form or sending a write', async ({ page }) => {
  const dialog = await openPrefix(page, ['user:a', 'user:b'])
  await dialog.getByRole('button', { name: '取消' }).click()
  await page.evaluate(async () => {
    const { useConnectionsStore } = await import('/src/stores/connections.js')
    useConnectionsStore().connections[0].environment = 'production'
  })
  await page.locator('.batch-btn').filter({ hasText: '⋯' }).click()
  await page.getByRole('button', { name: '改前缀' }).click()
  await dialog.getByLabel('新前缀').fill('prod:')
  await checkButton(dialog).click()
  const submit = executeButton(dialog)
  await expect(submit).toBeEnabled()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await submit.click()
  await expect(page.locator('.confirmation-accept')).toBeDisabled()
  await page.locator('.confirmation-cancel').click()
  await expect(dialog.getByLabel('新前缀')).toHaveValue('prod:')
  expect(await page.evaluate(() => window.renames)).toEqual([])
  await submit.click()
  await page.locator('.confirmation-typed input').fill('CONFIRM')
  await page.locator('.confirmation-accept').click()
  await expect(page.getByRole('button', { name: '成功 2', exact: true })).toBeVisible()
  expect(await page.evaluate(() => window.renames.length)).toBe(1)
})

test('a single plain name defaults to add in English and a lost reply blocks a second submission', async ({ page }) => {
  await openPrefix(page, ['cart'])
  await page.evaluate(async () => {
    const { setLanguage } = await import('/src/i18n/index.js')
    const { useSettingsStore } = await import('/src/stores/settings.js')
    setLanguage('en')
    useSettingsStore().setTheme('dark')
    window.renameResult = { success: false, code: 'outcome_unknown' }
  })
  const dialog = page.getByRole('dialog', { name: 'Change key prefixes' })
  await expect(page.locator('.prefix-mask.theme-dark')).toBeVisible()
  await dialog.getByLabel('New prefix').fill('shop:')
  await expect(dialog).toContainText('shop:cart')
  await dialog.getByRole('button', { name: 'Check and preview' }).click()
  await dialog.getByRole('button', { name: 'Run changes (1)' }).click()
  await expect(page.locator('.write-warning')).toBeVisible()
  const results = page.getByRole('dialog', { name: /Results/ })
  await expect(results.getByRole('button', { name: 'Unknown 1' })).toBeVisible()
  await expect(results.getByRole('button', { name: 'Recheck failed keys' })).toHaveCount(0)
  await results.getByRole('button', { name: 'Done' }).click()
  await page.locator('.tree-bulk-btn[title="Multi-select"]').click()
  await page.locator('.tree-scroll .leaf-row').first().click()
  await page.locator('.batch-btn').filter({ hasText: '⋯' }).click()
  await page.locator('.more-item').filter({ hasText: 'Rename prefix' }).click()
  await dialog.getByLabel('New prefix').fill('shop:')
  await dialog.getByRole('button', { name: 'Check and preview' }).click()
  await dialog.getByRole('button', { name: 'Run changes (1)' }).click()
  await expect(dialog.getByRole('alert')).toContainText(/unknown/i)
  expect(await page.evaluate(() => window.renames.length)).toBe(1)
})

test('a late or incomplete check cannot enable execution; a changed prefix needs a fresh check', async ({ page }) => {
  const dialog = await openPrefix(page, ['old:a', 'old:b'])
  const input = dialog.getByLabel('新前缀')
  await input.fill('first:')
  await page.evaluate(() => { window.deferPreview = true })
  await checkButton(dialog).click()
  await expect(dialog.getByText('检查中…')).toBeVisible()
  await input.fill('second:')
  await page.evaluate(() => {
    window.deferPreview = false
    window.finishPreview({ rows: ['a', 'b'].map(k => ({ key: 'old:' + k, target: 'first:' + k, status: 'ready' })) })
    window.previewResult = { rows: [{ key: 'old:a', target: 'second:a', status: 'ready' }] }
  })
  await expect(executeButton(dialog)).toHaveCount(0)
  await checkButton(dialog).click()
  await expect(dialog.getByRole('alert')).toContainText('检查未完成')
  await expect(executeButton(dialog)).toHaveCount(0)
  await page.evaluate(() => { window.previewResult = null })
  await checkButton(dialog).click()
  await expect(executeButton(dialog)).toHaveText('执行 2 项')
  await input.fill('third:')
  await expect(executeButton(dialog)).toHaveCount(0)
  await checkButton(dialog).click()
  await expect(executeButton(dialog)).toHaveText('执行 2 项')
  await dialog.getByRole('button', { name: '添加前缀' }).click()
  await expect(executeButton(dialog)).toHaveCount(0)
  expect(await page.evaluate(() => window.renames)).toEqual([])
})

test('all conflicts disable execution and cancelling the checked preview leaves the selection intact', async ({ page }) => {
  const dialog = await openPrefix(page, ['old:a', 'old:b'])
  await page.evaluate(() => { window.conflict = 'new:a'; window.missing = 'old:b' })
  await dialog.getByLabel('新前缀').fill('new:')
  await checkButton(dialog).click()
  await expect(executeButton(dialog)).toBeDisabled()
  await expect(dialog.getByRole('status')).toContainText('可执行 0 · 冲突 1 · 失效 1')
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(page.locator('.leaf-row .leaf-check:checked')).toHaveCount(2)
  expect(await page.evaluate(() => window.renames)).toEqual([])
})
