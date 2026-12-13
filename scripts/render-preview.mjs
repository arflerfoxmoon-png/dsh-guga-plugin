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
      page.on('pageerror', error => errors.push(error.message))
      await page.route('https://guga.preview/**', async route => {
        const pathname = new URL(route.request().url()).pathname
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
      await menu.getByRole('button', { name: /DeepSeek-0.08x-福利/ }).waitFor()
      await page.screenshot({ path: resolve(output, `menu-groups-${colorScheme}-${width}.png`) })
      await menu.getByRole('button', { name: /DeepSeek-0.08x-福利/ }).click()
      await menu.getByRole('button', { name: /deepseek-v4-flash/ }).waitFor()
      await page.screenshot({ path: resolve(output, `menu-models-${colorScheme}-${width}.png`) })
      await menu.getByRole('button', { name: /deepseek-v4-flash/ }).click()
      if (!(await trigger.getAttribute('aria-label')).includes('deepseek-v4-flash · DeepSeek-0.08x-福利')) {
        throw new Error('Grouped model did not become the exact active route')
      }
      await trigger.click()
      await menu.getByRole('searchbox').fill('0.8x pro')
      await menu.getByRole('button', { name: /deepseek-v4-pro/ }).waitFor()
      await page.keyboard.press('Escape')
      await menu.waitFor({ state: 'hidden' })
      await page.goto('https://guga.preview/?cold')
      await trigger.filter({ hasText: 'deepseek-v4-pro' }).waitFor({ timeout: 3000 })
      if (!(await trigger.innerText()).includes('high')) throw new Error('Missing effort before opening menu')
      await trigger.click()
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
