import { readFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { basename, resolve } from 'node:path'
import { chromium } from 'playwright'
import { build } from 'vite'

const output = resolve('.preview-shots')
const built = resolve(output, 'site')
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const account = {
  connected: true, baseURL: 'https://api.gugugagaapi.xyz',
  wallet: {
    username: 'relay.operator', balance: 115.3, used: 558.54, requests: 58381, source: 'wallet', updatedAt: Date.now(),
    packages: [
      { id: 'holiday', name: '圣诞生图套餐', meter: 'images', remaining: 36, total: 50, expiry: '2026-12-28' },
      { id: 'base', name: '基础生图套餐', meter: 'images', status: 'expired', expiry: '2026-11-27' },
    ],
    subscriptions: [],
  },
  update: { enabled: false, current: version },
}

async function checkSettings(page, colorScheme, width) {
  const controls = page.getByRole('region', { name: '插件更新' })
  const toggle = controls.getByRole('switch', { name: '自动更新' })
  const check = controls.getByRole('button', { name: '检查更新' })
  const screenshot = state => page.locator('.guga').screenshot({
    path: resolve(output, `${state}-${colorScheme}-${width}.png`), animations: 'disabled',
  })
  const update = { ...account.update }
  const actions = []
  const available = '0.4.0'
  const checking = Promise.withResolvers()
  await page.route(/\/guga\/(enableUpdates|disableUpdates|checkUpdate|installUpdate)$/, async route => {
    const request = route.request()
    const action = new URL(request.url()).pathname.split('/').at(-1)
    actions.push([action, request.method(), request.headers()['x-dsh-guga']])
    if (action === 'enableUpdates' || action === 'disableUpdates') {
      update.enabled = action === 'enableUpdates'
      update.message = '已是最新正式版'
    } else if (action === 'checkUpdate') {
      await checking.promise
      update.available = available
      update.message = '发现新版本 v' + available
    } else {
      update.available = undefined
      update.installed = available
      update.message = '已安装 v' + available + '，重启 DSH 后生效'
    }
    await route.fulfill({ json: { ...account, update } })
  })
  await page.goto('https://guga.preview/')
  await toggle.waitFor()
  assert.equal(await toggle.isChecked(), false)
  assert.equal(await page.locator('progress').getAttribute('value'), '72')
  assert.equal(await page.getByText('已过期').count(), 1)
  const hint = await controls.locator('small').boundingBox()
  const versionBox = await controls.locator('.guga-version').boundingBox()
  assert.equal(hint.y < versionBox.y, width <= 420)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await screenshot('account')
  const refreshWallet = page.getByRole('button', { name: '刷新余额' })
  const balances = [
    { accountError: '余额刷新失败（500）', wallet: {
      ...account.wallet, source: 'authorization', packages: [],
    } },
    { wallet: { username: 'relay.operator', source: 'usage', updatedAt: Date.now(),
      balance: 0, used: 23.45, packages: [], subscriptions: [] } },
    { accountError: '余额请求超时，请稍后刷新。', wallet: { username: 'relay.operator', packages: [], subscriptions: [] } },
  ]
  for (const [i, state] of balances.entries()) {
    await page.route('**/guga/status', async route => {
      assert.equal(route.request().method(), 'GET')
      assert.equal(route.request().headers()['x-dsh-guga'], '1')
      await route.fulfill({ json: { ...account, ...state } })
    }, { times: 1 })
    await refreshWallet.click()
    await page.getByText(['授权时的数据', '账户摘要', '余额请求超时'][i], { exact: false }).waitFor()
    assert.equal(await page.locator('.guga-metrics dd').count(), [3, 2, 0][i])
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await screenshot(['authorization', 'summary', 'offline'][i])
  }
  await refreshWallet.click()
  await page.getByText('圣诞生图套餐').waitFor()
  assert.equal(await page.getByRole('alert').count(), 0)
  await page.route('**/guga/enableUpdates', route => route.fulfill({
    status: 503, json: { message: '插件管理服务暂不可用。' },
  }), { times: 1 })
  await toggle.click()
  await page.getByRole('alert').filter({ hasText: '插件管理服务暂不可用。' }).waitFor()
  assert.equal(await toggle.isChecked(), false)
  await toggle.press('Space')
  await controls.getByText('已是最新正式版').waitFor()
  assert.equal(await toggle.isChecked(), true)
  await screenshot('enabled')
  await toggle.click()
  await page.getByRole('switch', { checked: false, disabled: false }).waitFor()
  await check.click()
  await controls.getByRole('button', { name: '检查中…', disabled: true }).waitFor()
  assert.equal(await toggle.isDisabled(), true)
  checking.resolve()
  const install = controls.getByRole('button', { name: '安装 v' + available })
  await install.waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await screenshot('available')
  await install.click()
  await controls.getByText(/重启 DSH 后生效/).waitFor()
  await controls.getByText(/运行中版本/).waitFor()
  assert.equal(await controls.getByRole('button').count(), 0)
  assert.deepEqual(actions, ['enableUpdates', 'disableUpdates', 'checkUpdate', 'installUpdate']
    .map(action => [action, 'POST', '1']))
  await screenshot('installed')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  // Some old installations serve the shell instead of the missing JSON route.
  await page.route('**/guga/status', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }), { times: 1 })
  await page.reload()
  await page.getByRole('alert').filter({ hasText: '重启 DSH' }).waitFor()
  await page.route('**/guga/status', route => route.fulfill({ json: {
    connected: false, baseURL: account.baseURL, update: { ...account.update, supported: false },
  } }), { times: 1 })
  await page.getByRole('button', { name: '重试' }).click()
  await page.getByText(/请手动安装新版插件/).waitFor()
  assert.equal(await toggle.count(), 0)
  assert.equal(await check.count(), 0)
}
await mkdir(output, { recursive: true })
await build({ root: 'preview', build: { outDir: built, emptyOutDir: false } })
const browser = await chromium.launch({ executablePath: process.env.GUGA_PREVIEW_CHROMIUM })
try {
  for (const colorScheme of ['light', 'dark']) {
    for (const width of [564, 421, 390, 320]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme })
      const errors = []
      let refreshes = 0
      let response = 200
      page.setDefaultTimeout(4500)
      page.on('pageerror', error => errors.push(error.message))
      await page.route('https://guga.preview/**', async route => {
        const pathname = new URL(route.request().url()).pathname
        if (pathname === '/guga/status') return route.fulfill({ json: account })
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
      await checkSettings(page, colorScheme, width)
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
