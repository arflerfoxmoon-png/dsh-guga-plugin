import { readFile, mkdir } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { chromium } from 'playwright'
import { build } from 'vite'

const output = resolve('.preview-shots')
const built = resolve(output, 'site')
await mkdir(output, { recursive: true })
await build({ root: 'preview', build: { outDir: built, emptyOutDir: false } })
const browser = await chromium.launch({ executablePath: process.env.GUGA_PREVIEW_CHROMIUM })
try {
  for (const colorScheme of ['light', 'dark']) {
    for (const width of [1100, 420]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme })
      const errors = []
      let refreshes = 0
      let response = 200
      page.setDefaultTimeout(4500)
      page.on('pageerror', error => errors.push(error.message))
      await page.route('https://guga.preview/**', async route => {
        const pathname = new URL(route.request().url()).pathname
        if (pathname === '/guga/refreshModels') {
          if (route.request().method() !== 'POST' || route.request().headers()['x-dsh-guga'] !== '1') {
            errors.push('Refresh must use the protected POST route')
          }
          refreshes++
          await route.fulfill({ status: response, json: { ok: response === 200 } })
          return
        }
        const file = pathname.startsWith('/assets/') ? resolve(built, 'assets', basename(pathname)) : resolve(built, 'index.html')
        await route.fulfill({ path: file, body: await readFile(file) })
      })
      await page.goto('https://guga.preview/')
      await page.locator('.guga').waitFor()
      await page.screenshot({ path: resolve(output, `account-${colorScheme}-${width}.png`), fullPage: true })
      await page.goto('https://guga.preview/?models')
      const trigger = page.getByRole('button', { name: /^模型：/ })
      await trigger.click()
      const menu = page.getByRole('dialog', { name: '选择模型' })
      await menu.getByRole('button', { name: '官方 API' }).waitFor()
      await page.screenshot({ path: resolve(output, `menu-sources-${colorScheme}-${width}.png`) })
      await menu.getByRole('button', { name: '咕嘎 API' }).click()
      const series = menu.getByRole('button', { name: /^DeepSeek / })
      await series.click()
      await page.screenshot({ path: resolve(output, `menu-groups-${colorScheme}-${width}.png`) })
      const pro = menu.getByRole('button', { name: /deepseek-v4-pro/ })
      await pro.press('Enter')
      const leaf = menu.getByRole('button', { name: /DeepSeek-0.08x-福利/ })
      await leaf.waitFor()
      if (!(await leaf.innerText()).includes('0.08x') || await menu.locator('.guga-model-leaf').count() !== 2) {
        throw new Error('Expected both price groups')
      }
      await page.screenshot({ path: resolve(output, `menu-models-${colorScheme}-${width}.png`) })
      await pro.click()
      await menu.getByRole('button', { name: /deepseek-v4-flash/ }).click()
      await leaf.click()
      if (!(await trigger.getAttribute('aria-label')).includes('deepseek-v4-flash · DeepSeek-0.08x-福利')) {
        throw new Error('Grouped model did not become the exact active route')
      }
      await trigger.click()
      await menu.getByRole('searchbox').fill('0.8x pro')
      await menu.getByRole('button', { name: /deepseek-v4-pro/ }).waitFor()
      await page.keyboard.press('Escape')
      await menu.waitFor({ state: 'hidden' })
      const loadCount = () => page.locator('body').getAttribute('data-loads')
      if (refreshes || await loadCount() !== '0') throw new Error('Automatic directory fetch')
      response = 502
      await trigger.click()
      await menu.getByRole('button', { name: '刷新目录' }).click()
      await menu.getByRole('alert').waitFor()
      await menu.getByRole('button', { name: '咕嘎 API' }).click()
      await series.waitFor()
      if (refreshes !== 1) throw new Error('Unexpected retries')
      response = 200
      await page.goto('https://guga.preview/?cold')
      await trigger.click()
      await menu.getByText('暂无模型，请点「刷新目录」。').waitFor()
      if (refreshes !== 1 || await loadCount() !== '0') throw new Error('Cold open initiated I/O')
      await menu.getByRole('button', { name: '刷新目录' }).click()
      await trigger.filter({ hasText: 'deepseek-v4-pro' }).waitFor({ timeout: 3000 })
      if (refreshes !== 2 || await loadCount() !== '1' || !(await trigger.innerText()).includes('high')) {
        throw new Error('Explicit refresh failed')
      }
      await menu.locator('.guga-model-effort').click()
      await menu.getByRole('button', { name: /High/ }).waitFor({ timeout: 3000 })
      await page.goto('https://guga.preview/?blank')
      await trigger.click()
      await menu.getByRole('searchbox').fill('gpt-5.6-sol')
      await menu.getByRole('button', { name: /gpt-5.6-sol/ }).click()
      await menu.waitFor({ state: 'hidden' })
      const route = await page.locator('body').getAttribute('data-selected')
      if (!route?.startsWith('guga/') || !route.endsWith('::gpt-5.6-sol')
        || !(await trigger.getAttribute('aria-label')).includes('gpt-5.6-sol')) {
        throw new Error('Blank session lost the acknowledged model before the first projection')
      }
      if (errors.length) throw new Error(errors.join('\n'))
      await page.close()
    }
  }
} finally {
  await browser.close()
}
