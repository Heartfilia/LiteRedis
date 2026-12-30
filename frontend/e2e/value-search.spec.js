import { test, expect } from '@playwright/test'
import { installWailsMock } from './wails-mock.js'

async function setup(page, count = 0) {
  await installWailsMock(page)
  await page.goto('/')
  await page.evaluate(count => {
    const names = count ? Array.from({ length: count }, (_, i) => `demo:${i}`) : ['user:1', 'user:2', 'meta:1', 'user:3', 'missing', 'binary']
    window.loaded = names.map(name => ({ name, type: name === 'user:3' ? 'hash' : 'string', ttl: -1 }))
    window.calls = []
    window.go.main.App = new Proxy(window.go.main.App, { get(target, method) {
      return async (...args) => {
        window.calls.push([method, ...args])
        if (method === 'ScanKeys') return { keys: window.loaded, has_more: true, next_cursor: 99 }
        if (method === 'GetValue') return { key: args[1], type: 'string', string_val: 'server ' + args[1], ttl: -1, edit_token: 'seed' }
        if (method === 'SearchLoadedValues') {
          const req = args[3]
          if (window.delayAt === ++window.batchCount) await new Promise(resolve => { window.resumeSearch = resolve })
          if (window.failure && (!window.failAt || window.failAt === window.batchCount)) return window.failure
          const delay_ms = window.delayMS || ({ development: 80, production: 300 }[req.environment] ?? 150)
          return { read_bytes: (req.offset + req.keys.length) * 1024, delay_ms, rows: req.keys.map(({ name: key, type }) => {
            if (key === 'binary' || key === 'missing') return { key, type, state: key }
            if (key === 'user:2') return { key, type, state: 'miss' }
            return { key, type, state: 'match', kind: type === 'hash' ? 'value' : 'text', location: 'city', offset: 3,
              before: '<img src=x>', match: req.query, after: '🌊' }
          }) }
        }
        if (method === 'CancelValueSearch') return
        return target[method](...args)
      }
    } })
    window.batchCount = 0
  }, count)
  await page.locator('.conn-item .conn-main').first().click()
  await expect(page.locator('.tree-scroll .node-row').first()).toBeVisible()
  await page.evaluate(async () => {
    const { useConnectionsStore } = await import('/src/stores/connections.js')
    Object.assign(useConnectionsStore().connections[0], { updated_at: '2026-12-28T10:00:00Z', environment: 'development' })
    window.calls = []
  })
  return page.locator('.value-search')
}

const calls = (page, method) => page.evaluate(name => window.calls.filter(c => c[0] === name), method)
const open = async page => page.getByRole('button', { name: 'Value 搜索', exact: true }).click()
const search = async (panel, term = '上海') => {
  await panel.locator('.query input').fill(term)
  await panel.locator('.start').click()
}

test('the two toolbar panels share one highlight and toggle back to the original list', async ({ page }) => {
  const values = await setup(page)
  const valueButton = page.locator('.value-search-toggle')
  const filterButton = page.locator('.filter-toggle button').first()
  const filters = page.locator('.filter-panel')
  const list = page.locator('.tree-scroll')
  const background = button => button.evaluate(el => getComputedStyle(el).backgroundColor)
  await list.evaluate(el => { window.originalTree = el })
  await filterButton.click()
  await expect(filters).toBeVisible()
  await expect(filterButton).toHaveAttribute('aria-expanded', 'true')
  await expect(valueButton).toHaveAttribute('aria-pressed', 'false')
  await page.mouse.move(0, 0)
  const highlight = await background(filterButton)
  const idle = await background(valueButton)
  expect(highlight).not.toBe(idle)
  await filters.locator('select').first().selectOption('hash')
  await valueButton.click()
  await expect(filters).toHaveCount(0)
  await expect(values).toBeVisible()
  await expect(values.locator('.query input')).toBeFocused()
  await expect(values.locator('.options')).toContainText('范围 6 个 Key')
  await expect(filterButton).toHaveAttribute('aria-expanded', 'false')
  await expect(valueButton).toHaveAttribute('aria-pressed', 'true')
  await expect(list).toBeHidden()
  await page.mouse.move(0, 0)
  expect(await background(valueButton)).toBe(highlight)
  expect(await background(filterButton)).toBe(idle)
  await filterButton.click()
  await expect(values).toHaveCount(0)
  await expect(filters).toBeVisible()
  await expect(filters.locator('select').first()).toHaveValue('')
  await expect(valueButton).toHaveAttribute('aria-pressed', 'false')
  await filterButton.click()
  await expect(filters).toHaveCount(0)
  await expect(list).toBeVisible()
  await valueButton.click()
  await valueButton.click()
  await expect(values).toHaveCount(0)
  await expect(filters).toHaveCount(0)
  await expect(list).toBeVisible()
  await expect(valueButton).toHaveAttribute('aria-pressed', 'false')
  await expect(filterButton).toHaveAttribute('aria-expanded', 'false')
  expect(await list.evaluate(el => el === window.originalTree)).toBe(true)
  expect(await calls(page, 'ScanKeys')).toEqual([])
  expect(await calls(page, 'SearchLoadedValues')).toEqual([])
})

test('applied filters keep their count without a second highlight in a narrow dark toolbar', async ({ page }) => {
  const panel = await setup(page, 1001)
  await page.evaluate(async () => {
    const { setLanguage } = await import('/src/i18n/index.js')
    const { useSettingsStore } = await import('/src/stores/settings.js')
    setLanguage('en')
    useSettingsStore().setTheme('dark')
    document.querySelector('.key-tree-panel').style.width = '250px'
  })
  const filter = page.locator('.filter-toggle')
  const toggle = filter.locator('button').first()
  await toggle.click()
  await page.locator('.filter-panel select').first().selectOption('string')
  await page.locator('.filter-panel .apply').click()
  await expect(filter).toContainText('1001/1001')
  await expect(filter).not.toHaveClass(/active/)
  await page.locator('.value-search-toggle').click()
  await expect(panel).toBeVisible()
  await expect(filter).not.toHaveClass(/active/)
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(await page.locator('.list-tools').evaluate(el => {
    const boxes = [...el.children].map(child => child.getBoundingClientRect())
    return el.scrollWidth <= el.clientWidth && boxes.every(box => box.top === boxes[0].top) &&
      boxes[0].right <= boxes[1].left && boxes[1].right <= boxes[2].left
  })).toBe(true)
  await toggle.click()
  await expect(page.locator('.filter-panel select').first()).toHaveValue('string')
  await page.locator('.filter-panel input').first().press('Escape')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(filter).toContainText('1001/1001')
  await page.locator('.value-search-toggle').click()
  await filter.getByLabel('Clear filters').click()
  await expect(filter).not.toContainText('1001/1001')
  await expect(panel).toBeVisible()
})

test('switching to Value search stops metadata batches and ignores a late snapshot', async ({ page }) => {
  const panel = await setup(page, 501)
  await page.evaluate(() => {
    window.go.main.App = new Proxy(window.go.main.App, { get(target, name) {
      if (name !== 'InspectLoadedKeys') return target[name]
      return async (...args) => {
        window.calls.push([name, ...args])
        await new Promise(resolve => { window.finishMetadata = resolve })
        return args[2].map(name => ({ name, type: 'none', ttl: -2 }))
      }
    } })
  })
  await page.locator('.filter-toggle button').first().click()
  await page.locator('.filter-panel').getByText(/补充已加载/).click()
  await expect.poll(() => calls(page, 'InspectLoadedKeys')).toHaveLength(1)
  await open(page)
  await expect(panel).toBeVisible()
  await page.evaluate(() => window.finishMetadata())
  await expect(panel.locator('.options')).toContainText('501 个 Key')
  await expect(page.locator('.refresh-keys')).toBeEnabled()
  await page.locator('.filter-toggle button').first().click()
  await expect(page.locator('.filter-panel').getByText(/补充已加载/)).toBeEnabled()
  expect(await calls(page, 'InspectLoadedKeys')).toHaveLength(1)
})

test('loaded-only search highlights safe snippets and reports skipped keys separately', async ({ page }) => {
  const panel = await setup(page)
  await open(page)
  await expect(panel.locator('.query input')).toBeFocused()
  await expect(panel.locator('.start')).toBeDisabled()
  await panel.locator('.query input').fill('上海')
  expect(await calls(page, 'SearchLoadedValues')).toEqual([])
  await page.keyboard.press('Enter')
  await expect(panel.getByRole('status')).toContainText('6 / 6')
  await expect(panel.locator('.hit')).toHaveCount(3)
  await expect(panel.locator('mark').first()).toHaveText('上海')
  await expect(panel.locator('.excerpt img')).toHaveCount(0)
  await expect(panel.locator('.hit').last()).toContainText('字段值 · city')
  await expect(panel.locator('.filters')).toContainText('未命中 1')
  await panel.getByRole('button', { name: '跳过 2' }).click()
  await expect(panel.locator('.skipped')).toHaveCount(2)
  await expect(panel.locator('.results')).toContainText('已失效')
  await expect(panel.locator('.results')).toContainText('非 UTF-8')
  expect(await calls(page, 'ScanKeys')).toEqual([])
  expect(await calls(page, 'GetValue')).toEqual([])
  expect(await page.evaluate(() => JSON.stringify(localStorage).includes('上海'))).toBe(false)
  await panel.locator('.back').click()
  await expect(page.locator('.btn-load-more')).toBeVisible()
  expect(await page.evaluate(async () => (await import('/src/stores/workspace.js')).useWorkspaceStore().activeSession.cursor)).toBe(99)
})

test('advanced filters, prefix, case and type scope a read-only search', async ({ page }) => {
  const panel = await setup(page)
  await page.evaluate(async () => {
    const { useConnectionsStore } = await import('/src/stores/connections.js')
    useConnectionsStore().connections[0].read_only = true
  })
  await page.getByText('高级筛选').click()
  await page.locator('.filter-panel select').first().selectOption('string')
  await page.locator('.filter-panel .apply').click()
  await open(page)
  await panel.locator('.scope input').fill('user:')
  await panel.locator('.scope select').selectOption('hash')
  await expect(panel.locator('.start')).toBeDisabled()
  await expect(panel.getByRole('alert')).toContainText('没有已加载')
  await panel.locator('.scope select').selectOption('')
  await panel.getByLabel('区分大小写').check()
  await search(panel, 'A.*')
  await expect(panel.locator('.hit')).toHaveCount(1)
  const sent = await calls(page, 'SearchLoadedValues')
  expect(sent).toEqual([['SearchLoadedValues', 'conn-dev', 0, '2026-12-28T10:00:00Z', {
    id: expect.any(String), case_sensitive: true, query: 'A.*', environment: 'development', confirmed: false, total: 2, offset: 0,
    keys: [{ name: 'user:1', type: 'string' }, { name: 'user:2', type: 'string' }],
  }]])
  await panel.locator('.query input').fill('another')
  await expect(panel.locator('.hit')).toHaveCount(0)
  await expect(panel.locator('.summary')).toHaveCount(0)
  expect(await calls(page, 'SearchLoadedValues')).toHaveLength(1)
})

test('opening a match preserves editor drafts and leaves the results available', async ({ page }) => {
  const panel = await setup(page)
  await page.locator('.tree-bulk-btn[title="展开全部"]').click()
  await page.locator('.leaf-label[title="user:1"]').click()
  const editor = page.locator('.editor-body:visible .string-editor textarea')
  await editor.fill('unsaved draft')
  await open(page)
  await search(panel)
  await panel.locator('.hit').filter({ hasText: 'meta:1' }).dblclick()
  await expect(editor).toHaveValue('server meta:1')
  await expect(page.locator('.key-tab.preview')).toHaveCount(0)
  await panel.locator('.hit').filter({ hasText: 'user:1' }).click()
  await expect(editor).toHaveValue('unsaved draft')
  await expect(page.locator('.key-tab.dirty')).toHaveCount(1)
  await expect(panel.locator('.hit')).toHaveCount(3)
  expect(await calls(page, 'SetStringChecked')).toEqual([])
  expect((await calls(page, 'GetValue')).map(c => c[2])).toEqual(['user:1', 'meta:1'])
})

test('stop keeps completed batches, ignores a late reply and allows a fresh search with pagination', async ({ page }) => {
  const panel = await setup(page, 37)
  await open(page)
  await page.evaluate(() => { window.delayAt = 2 })
  await search(panel, 'first')
  await expect.poll(() => page.evaluate(() => window.batchCount)).toBe(2)
  await panel.locator('.stop').click()
  await expect(panel.getByRole('status')).toContainText('已停止')
  await expect(panel.locator('.hit')).toHaveCount(16)
  const sent = await calls(page, 'SearchLoadedValues')
  expect(await calls(page, 'CancelValueSearch')).toEqual([['CancelValueSearch', sent[0][4].id]])
  await search(panel, 'second')
  await page.evaluate(() => window.resumeSearch())
  await expect(panel.getByRole('status')).toContainText('37 / 37')
  await expect(panel.locator('.hit')).toHaveCount(20)
  await panel.getByRole('button', { name: '下一页' }).click()
  await expect(panel.locator('.hit')).toHaveCount(17)
  await expect(panel.locator('mark').last()).toHaveText('second')
  expect((await calls(page, 'SearchLoadedValues')).map(c => c[4].keys.length)).toEqual([16, 16, 16, 16, 5])
})

for (const reason of ['DB', 'profile', 'list', 'back', 'filter panel', 'Value search toggle']) {
  test(`changing ${reason} discards pending results and cancels further reads`, async ({ page }) => {
    const panel = await setup(page, 33)
    await open(page)
    await page.evaluate(() => { window.delayAt = 1 })
    await search(panel)
    await expect.poll(() => page.evaluate(() => window.batchCount)).toBe(1)
    if (reason === 'DB') await page.locator('.db-select').selectOption('2')
    if (reason === 'profile') await page.evaluate(async () => {
      const { useConnectionsStore } = await import('/src/stores/connections.js')
      useConnectionsStore().connections[0].updated_at = 'changed'
    })
    if (reason === 'list') await page.locator('.refresh-keys').click()
    if (reason === 'back') await panel.locator('.back').click()
    if (reason === 'filter panel') await page.locator('.filter-toggle button').first().click()
    if (reason === 'Value search toggle') await page.locator('.value-search-toggle').click()
    await expect.poll(() => calls(page, 'CancelValueSearch')).toHaveLength(1)
    await page.evaluate(() => window.resumeSearch())
    await expect(panel.locator('.summary')).toHaveCount(0)
    await expect(panel.locator('.hit')).toHaveCount(0)
    if (['DB', 'back', 'filter panel', 'Value search toggle'].includes(reason)) await expect(panel).toHaveCount(0)
    if (reason === 'filter panel') await expect(page.locator('.filter-panel')).toBeVisible()
    if (reason === 'Value search toggle') await expect(page.locator('.tree-scroll')).toBeVisible()
    expect(await calls(page, 'SearchLoadedValues')).toHaveLength(1)
  })
}

test('merged groups include each loaded name once and preserve both cursors', async ({ page }) => {
  const panel = await setup(page)
  await page.evaluate(async () => {
    const { useWorkspaceStore } = await import('/src/stores/workspace.js')
    const ws = useWorkspaceStore()
    ws.keepPrevSearch = true
    ws.searchSessions = [
      { id: 'all', pattern: '*', keys: window.loaded, cursor: 99 },
      { id: 'one', pattern: 'user:*', keys: window.loaded.slice(0, 2), cursor: 3, hasMore: true },
      { id: 'two', pattern: '*:1', keys: [window.loaded[0], window.loaded[2]], cursor: 7, hasMore: true },
    ]
    ws.activeSessionId = 'two'
  })
  await open(page)
  await search(panel)
  await expect(panel.getByRole('status')).toContainText('3 / 3')
  expect((await calls(page, 'SearchLoadedValues'))[0][4].keys.map(k => k.name)).toEqual(['user:1', 'user:2', 'meta:1'])
  await panel.locator('.back').click()
  await expect(page.locator('.merged-scroll .btn-load-more')).toHaveCount(2)
  expect(await page.evaluate(async () => (await import('/src/stores/workspace.js')).useWorkspaceStore().displaySessions.map(s => s.cursor))).toEqual([3, 7])
  expect(await calls(page, 'ScanKeys')).toEqual([])
})

test('search and return preserve the loaded tree scroll and do not fetch more pages', async ({ page }) => {
  const panel = await setup(page, 300)
  await page.locator('.tree-bulk-btn[title="展开全部"]').click()
  const list = page.locator('.tree-scroll')
  await list.evaluate(el => { el.scrollTop = 1200 })
  await expect.poll(() => list.evaluate(el => el.scrollTop)).toBe(1200)
  await open(page)
  await panel.locator('.scope input').fill('demo:299')
  await search(panel)
  await expect(panel.locator('.hit')).toHaveCount(1)
  await panel.locator('.back').click()
  await expect(list).toBeVisible()
  await expect.poll(() => list.evaluate(el => el.scrollTop)).toBe(1200)
  expect(await calls(page, 'ScanKeys')).toEqual([])
})

test('English narrow dark panel blocks oversize ranges and reports incomplete reads', async ({ page }) => {
  const panel = await setup(page, 1001)
  await page.evaluate(async () => {
    const { setLanguage } = await import('/src/i18n/index.js')
    const { useSettingsStore } = await import('/src/stores/settings.js')
    setLanguage('en')
    useSettingsStore().setTheme('dark')
    document.querySelector('.key-tree-panel').style.width = '250px'
    window.failure = { rows: [] }
  })
  await page.getByRole('button', { name: 'Value search', exact: true }).click()
  await panel.locator('.query input').fill('keyword')
  await expect(panel.getByRole('alert')).toContainText('1,000')
  await expect(panel.locator('.start')).toBeDisabled()
  await panel.locator('.scope input').fill('demo:1000')
  await panel.locator('.start').click()
  await expect(panel.getByRole('status')).toContainText('Interrupted')
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(await calls(page, 'SearchLoadedValues')).toHaveLength(1)
})

async function setEnvironment(page, environment) {
  await page.evaluate(async env => {
    const { useConnectionsStore } = await import('/src/stores/connections.js')
    Object.assign(useConnectionsStore().connections[0], { environment: env, read_only: true })
  }, environment)
}

test('production search needs fresh confirmation, cancellation and target changes cause zero reads', async ({ page }) => {
  const panel = await setup(page, 7)
  await setEnvironment(page, 'production')
  await open(page)
  await expect(panel.locator('.policy')).toContainText('生产 · 最多 100 个 Key · 单个 64 KiB · 预算 5 MiB')
  const prompt = page.getByRole('alertdialog')
  await search(panel, 'query-private')
  for (const label of ['生产环境', 'dev · DB 0', '7 个 Key', '5 MiB', '网络负载']) await expect(prompt).toContainText(label)
  await expect(prompt).not.toContainText('query-private')
  await page.keyboard.press('Escape')
  await expect(prompt).toHaveCount(0)
  expect(await calls(page, 'SearchLoadedValues')).toHaveLength(0)
  await panel.locator('.start').click()
  await expect(prompt).toBeVisible()
  await setEnvironment(page, 'staging')
  await expect(prompt).toHaveCount(0)
  expect(await calls(page, 'SearchLoadedValues')).toHaveLength(0)
  await setEnvironment(page, 'production')
  await panel.locator('.start').click()
  await prompt.locator('.confirmation-accept').click()
  await expect(panel.getByRole('status')).toContainText('7 / 7')
  await expect(panel.locator('.meter')).toContainText('7 KiB / 5 MiB')
  const sent = (await calls(page, 'SearchLoadedValues')).map(c => c[4])
  expect(sent.map(req => [req.confirmed, req.offset, req.total, req.keys.length])).toEqual([[true, 0, 7, 5], [true, 5, 7, 2]])
  await panel.locator('.start').click()
  await prompt.locator('.confirmation-cancel').click()
  await expect(panel.locator('.hit')).toHaveCount(7)
  expect(await calls(page, 'SearchLoadedValues')).toHaveLength(2)
})

test('production and staging limits follow the active profile and count the filtered selection', async ({ page }) => {
  const panel = await setup(page, 501)
  await open(page)
  await panel.locator('.query input').fill('text')
  for (const [env, count] of [['', 500], ['staging', 500], ['production', 100]]) {
    await setEnvironment(page, env)
    await expect(panel.getByRole('alert')).toContainText(`最多搜索 ${count} 个 Key`)
    await expect(panel.locator('.start')).toBeDisabled()
  }
  await panel.locator('.scope input').fill('demo:500')
  await panel.locator('.start').click()
  await expect(page.getByRole('alertdialog')).toContainText('搜索范围：1 个 Key')
  await page.locator('.confirmation-cancel').click()
  expect(await calls(page, 'SearchLoadedValues')).toHaveLength(0)
})

for (const [code, message] of [['budget', '预算已用尽'], ['timeout', '读取超时'], ['failed', '搜索中断']]) {
  test(`slow reads followed by ${code} preserve previous results without issuing another batch`, async ({ page }) => {
    const panel = await setup(page, 23)
    await setEnvironment(page, 'staging')
    await open(page)
    await page.evaluate(code => {
      window.delayMS = 600
      window.failAt = 2
      window.failure = { code, read_bytes: code === 'budget' ? 16 * 1024 * 1024 : 15360 }
    }, code)
    await search(panel)
    await expect(panel.locator('.slower')).toContainText('600 ms')
    await expect(panel.getByRole('status')).toContainText(message)
    await expect(panel.getByRole('status')).toContainText('10 / 23')
    await expect(panel.locator('.remaining')).toContainText('13 个 Key')
    await expect(panel.locator('.meter')).toContainText(code === 'budget' ? '16 MiB / 16 MiB' : '15 KiB / 16 MiB')
    await expect(panel.locator('.hit')).toHaveCount(10)
    expect(await calls(page, 'SearchLoadedValues')).toHaveLength(2)
  })
}
