import { expect, test } from '@playwright/test'
import { installWailsMock } from './wails-mock.js'

async function openCollection(page, value, search) {
  await installWailsMock(page, { keyCount: 200 })
  await page.goto('/')
  await page.evaluate(({ value, search }) => {
    window.__writes = []
    window.__offsets = []
    window.go.main.App = new Proxy(window.go.main.App, {
      get(target, method) {
        if (method === 'GetValue') return async (_id, key, _cursor, offset) => {
          window.__offsets.push(offset)
          return offset ? { key, type: 'list', list_val: ['tail'] } : { key, ...value }
        }
        if (method === 'SearchValue') return async () => search
        if (['HSetChecked', 'HDel', 'LRemoveAtChecked', 'LRem'].includes(method)) return async (...args) => {
          window.__writes.push([method, ...args])
          return { success: true }
        }
        return target[method]
      },
    })
  }, { value, search })
  await page.locator('.conn-item .conn-main').first().click()
  await expect(page.locator('.tree-scroll .node-row').first()).toBeVisible()
  await page.locator('.tree-bulk-btn[title="展开全部"]').click()
  await page.locator('.tree-scroll .node-row.leaf-row').first().click()
}

async function confirmRemove(page, row) {
  await row.locator('.delete-wrap button').click()
  await page.locator('.delete-popover .btn-confirm-yes').click()
}

test('sorted List deletes the selected occurrence, preserves the next offset, and offers no deletion without an index', async ({ page }) => {
  await openCollection(page, {
    type: 'list', list_val: ['A', 'B', 'A', 'C'], next_offset: 4, has_more: true, total_count: 5,
  }, { list_val: ['A', 'A'] })
  const editor = page.locator('.list-editor')
  const sort = editor.locator('.sortable-col')
  await sort.click()
  await expect(editor.locator('.val-preview')).toHaveText(['C', 'B', 'A', 'A'])
  await confirmRemove(page, editor.locator('.list-item').last())
  await expect(editor.locator('.list-item')).toHaveCount(3)
  expect(await page.evaluate(() => window.__writes)).toEqual([
    ['LRemoveAtChecked', 'conn-dev', 0, expect.any(String), 2, 'A'],
  ])
  await sort.click()
  await sort.click()
  await editor.locator('.btn-load-more').click()
  await expect(editor.locator('.val-preview')).toHaveText(['A', 'B', 'C', 'tail'])
  expect(await page.evaluate(() => window.__offsets.at(-1))).toBe(3)
  await editor.locator('.search-input').fill('A')
  await editor.locator('.btn-search').click()
  await expect(editor.locator('.val-preview')).toHaveText(['A', 'A'])
  await expect(editor.locator('.delete-wrap, .list-item input')).toHaveCount(0)
})

test('Hash search, main rows, and filtered calculations share successful edits and deletions', async ({ page }) => {
  await openCollection(page, {
    type: 'hash', hash_val: { other: '9', score1: '1' }, total_count: 3, has_more: true, next_cursor: 7,
  }, { hash_val: { score1: '1', score2: '2' } })
  const editor = page.locator('.hash-editor')
  await editor.locator('.search-input').fill('score*')
  await editor.locator('.fuzzy-check').click()
  await editor.locator('.btn-search').click()
  const row = editor.locator('tr').filter({ hasText: 'score2' })
  await row.getByRole('button', { name: '编辑' }).click()
  await page.locator('.expand-textarea').fill('7')
  await page.locator('.btn-save-modal').click()
  await expect(row.locator('.val-preview')).toHaveText('7')
  expect(await page.evaluate(() => window.__writes[0].slice(-4))).toEqual(['score2', '7', '2', true])
  await editor.locator('.btn-calc').click()
  await editor.locator('.calc-filter-btn').click()
  await editor.locator('.calc-rule-input').fill('^score')
  await editor.locator('.calc-run-btn').click()
  await expect(editor.locator('.calc-log-output')).toContainText('汇总结果: 8')
  await editor.locator('.calc-min-btn').click()
  await confirmRemove(page, editor.locator('tr').filter({ hasText: 'score1' }))
  await expect(editor.locator('.field-cell')).toHaveText(['score2'])
  await expect(editor.locator('.count')).toContainText('1/1')
  await editor.locator('.btn-calc').click()
  await expect(editor.locator('.calc-log-output')).not.toContainText('汇总结果: 8')
  await editor.locator('.calc-run-btn').click()
  await expect(editor.locator('.calc-log-output')).toContainText('汇总结果: 7')
  await editor.locator('.calc-min-btn').click()
  await editor.locator('.btn-clear-search').click()
  await expect(editor.locator('.field-cell')).toHaveText(['other', 'score2'])
  await expect(row.locator('.val-preview')).toHaveText('7')
})
