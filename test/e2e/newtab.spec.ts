import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Route } from '@playwright/test'
import type { BookmarksSnapshot } from '../../shared/schemas/bookmarks'
import { bookmarksReorderSchema } from '../../shared/schemas/bookmarks'
import { moveBookmarkItem, reorderCategories, reorderCategoryItems } from '../../shared/utils/bookmarks-mutations'

const newtab = '/__test-newtab/newtab.html'
const seed: BookmarksSnapshot = {
  version: 1,
  updatedAt: '2025-01-01T00:00:00.000Z',
  categories: [
    {
      id: 'tools', title: '测试工具', icon: 'i-lucide-wrench', order: 1,
      items: [
        { id: 'alpha', title: 'Alpha', url: 'https://example.com/alpha' },
        { id: 'beta', title: 'Beta', url: 'https://example.com/beta', unlisted: true }
      ]
    },
    {
      id: 'reading', title: '测试阅读', icon: 'i-lucide-book-open', order: 2,
      items: [{ id: 'gamma', title: 'Gamma', url: 'https://example.com/gamma' }]
    }
  ]
}

for (const mode of ['云端同步', '本地自定义']) {
  test(`新标签页保留${mode}的书签排序并同步离线缓存`, async ({ page, baseURL }) => {
    const owner = mode === '云端同步'
    let snapshot = structuredClone(seed)
    const requests: string[] = []
    const extension = new URL('../../extensions/newtab/', import.meta.url)
    const origin = new URL(baseURL!).origin
    const [html, script] = await Promise.all([
      readFile(new URL('newtab.html', extension), 'utf8'),
      readFile(new URL('newtab.js', extension), 'utf8')
    ])

    await page.route('**/__test-newtab/newtab.html', route => route.fulfill({
      contentType: 'text/html',
      body: html.replace('https://mhaibaraai.me', origin)
    }))
    await page.route('**/__test-newtab/newtab.css', route => route.fulfill({
      path: new URL('newtab.css', extension).pathname
    }))
    await page.route('**/__test-newtab/newtab.js', route => route.fulfill({
      contentType: 'application/javascript',
      body: script.replace('https://mhaibaraai.me', origin)
    }))
    await page.addInitScript(() => {
      if (window.top !== window || !location.pathname.startsWith('/__test-newtab/')) return
      window.addEventListener('message', (event) => {
        if (event.origin === location.origin && event.data?.type === 'yixuan:start-ready') {
          document.documentElement.dataset.startReady = 'true'
        }
      })
      Object.defineProperty(window, 'chrome', {
        value: {
          storage: {
            local: {
              get: async (key: string) => ({ [key]: JSON.parse(localStorage.getItem(key) ?? 'null') }),
              set: async (entries: Record<string, unknown>) => {
                for (const [key, value] of Object.entries(entries)) {
                  localStorage.setItem(key, JSON.stringify(value))
                }
              }
            }
          }
        }
      })
    })
    await page.route('**/api/_auth/session', route => route.fulfill({
      json: owner ? { user: { login: 'test-owner', role: 'owner' } } : {}
    }))
    await page.route('**/api/favicon?**', route => route.fulfill({ status: 204 }))
    await page.route('**/start', async (route) => {
      const response = await route.fetch()
      const body = await response.text()
      const clientSession = '<script>window.__NUXT__.config.public.auth.loadStrategy = "client-only"</script>'
      await route.fulfill({ response, body: body.replace('</body>', `${clientSession}</body>`) })
    })
    await page.route(/\/api\/bookmarks(?:\?|$)/, route => route.fulfill({ json: snapshot }))
    await page.route('**/api/bookmarks/reorder', (route) => {
      const action = bookmarksReorderSchema.parse(route.request().postDataJSON())
      requests.push(action.type)
      const categories = action.type === 'categories'
        ? reorderCategories(snapshot.categories, action.orderedIds)
        : action.type === 'items'
          ? reorderCategoryItems(snapshot.categories, action.categoryId, action.orderedIds)
          : moveBookmarkItem(snapshot.categories, action.itemId, action.targetCategoryId, action.targetIndex)
      snapshot = { version: snapshot.version + 1, updatedAt: new Date().toISOString(), categories }
      return route.fulfill({ json: snapshot })
    })

    const start = page.frameLocator('#start')
    const edit = async () => {
      await expect(page.locator('html')).toHaveAttribute('data-start-ready', 'true')
      await start.getByRole('button', { name: '管理书签' }).click()
      await start.getByRole('menuitem', { name: '开启编辑模式' }).click()
      await expect(start.getByText(mode, { exact: true })).toBeVisible()
    }
    const titles = start.locator('[data-category-column] h2')
    const tools = start.locator('[data-category-id="tools"]')
    const reading = start.locator('[data-category-id="reading"]')
    const toolLinks = tools.locator('a span.truncate')
    const readingLinks = reading.locator('a span.truncate')

    await page.goto(newtab)
    await edit()
    await start.getByRole('button', { name: '管理分类', exact: true }).click()
    const dialog = start.getByRole('dialog')
    await dialog.getByRole('button', { name: '分类操作' }).first().click()
    await start.getByRole('menuitem', { name: '下移' }).click()
    if (owner) await expect.poll(() => requests).toEqual(['categories'])
    await expect(dialog.getByRole('treeitem').first()).toContainText('测试阅读')
    await start.locator('body').press('Escape')
    await expect(titles).toHaveText(['测试阅读', '测试工具'])

    await tools.getByRole('button', { name: '书签操作' }).first().click()
    await start.getByRole('menuitem', { name: '下移' }).click()
    if (owner) await expect.poll(() => requests).toEqual(['categories', 'items'])
    await expect(toolLinks).toHaveText(['Beta', 'Alpha'])

    const handle = tools.locator('[data-item-handle]').first()
    await handle.hover()
    const source = (await handle.boundingBox())!
    const target = (await reading.locator('[data-bookmark-item]').first().boundingBox())!
    const sourceX = source.x + source.width / 2
    const sourceY = source.y + source.height / 2
    const targetX = target.x + target.width / 2
    const targetY = target.y + target.height / 4
    await page.mouse.move(sourceX, sourceY)
    await page.mouse.down()
    await page.mouse.move(sourceX + 10, sourceY, { steps: 3 })
    await page.mouse.move(targetX, targetY, { steps: 12 })
    await page.mouse.move(targetX + 2, targetY)
    await page.mouse.up()
    if (owner) await expect.poll(() => requests).toEqual(['categories', 'items', 'move-item'])
    await expect(readingLinks).toHaveText(['Beta', 'Gamma'])
    await expect(toolLinks).toHaveText(['Alpha'])

    const abortStart = (route: Route) => route.abort()
    await page.route('**/start', abortStart)
    await page.reload()
    await expect(page.locator('#status')).toHaveText('离线模式 · 显示缓存书签')
    await expect(page.locator('#categories h2')).toHaveText(['测试阅读', '测试工具'])
    await expect(page.locator('#categories a')).toHaveText(['Beta', 'Gamma', 'Alpha'])
    if (!owner) expect(requests).toEqual([])

    await page.unroute('**/start', abortStart)
    await page.reload()
    if (owner) await edit()
    await expect(titles).toHaveText(['测试阅读', '测试工具'])
    await expect(readingLinks).toHaveText(['Beta', 'Gamma'])
    await expect(toolLinks).toHaveText(['Alpha'])
  })
}
