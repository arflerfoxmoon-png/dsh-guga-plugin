import { readFile, mkdir } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { chromium } from 'playwright'
import { build } from 'vite'

const output = resolve('.preview-shots')
const built = resolve(output, 'site')
await mkdir(output, { recursive: true })
await build({ root: 'preview', build: { outDir: built, emptyOutDir: false } })
const browser = await chromium.launch()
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
      if (errors.length) throw new Error(errors.join('\n'))
      await page.close()
    }
  }
} finally {
  await browser.close()
}
