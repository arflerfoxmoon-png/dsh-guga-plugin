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

async function checkMenu(page, colorScheme, width) {
  const errors = []
  let refreshes = 0
  let response = 200
  let reads = 0
  const usage = [
    ['guga', 'DeepSeek-0.08x-福利::deepseek-v4-flash', 8],
    ['guga', 'DeepSeek-0.08x-福利::deepseek-v4-pro', 4],
    ['deepseek-account', 'deepseek-v4-pro', 1],
    ['deepseek-official', 'deepseek-v4-flash', 2],
    ['custom-b', 'gpt-4o', 3],
  ]
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (/two children with the same key|unique "key"|Each child in a list/i.test(message.text())) errors.push(message.text())
  })
  await page.route('https://guga.preview/guga/modelUsage', route => {
    const request = route.request()
    if (request.method() !== 'GET' || request.headers()['x-dsh-guga'] !== '1') errors.push('Unprotected history request')
    reads++
    return route.fulfill({ json: { usage } })
  })
  await page.route('https://guga.preview/guga/refreshModels', route => {
    const request = route.request()
    if (request.method() !== 'POST' || request.headers()['x-dsh-guga'] !== '1') errors.push('Unprotected refresh request')
    refreshes++
    return route.fulfill({ status: response, json: { ok: response === 200 } })
  })
  const body = page.locator('body')
  const trigger = page.getByRole('button', { name: /^模型：/ })
  const menu = page.getByRole('dialog', { name: '选择模型' })
  const search = menu.getByRole('searchbox')
  const rows = menu.locator('.guga-model-row')
  const button = name => menu.getByRole('button', { name })
  const effort = menu.getByRole('combobox', { name: '推理力度' })
  const open = async path => {
    const request = page.waitForResponse(r => r.url().endsWith('/guga/modelUsage'))
    await page.goto('https://guga.preview/?' + path)
    await (await request).finished()
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
    await trigger.click()
    await menu.waitFor()
  }
  const capture = async (state, branded) => {
    await page.mouse.move(0, 0)
    assert.equal(await menu.getAttribute('data-source'), branded ? 'guga' : 'native')
    assert.equal(await menu.locator('img').count(), branded ? 1 : 0)
    assert.equal(await menu.evaluate(el => getComputedStyle(el, '::after').maskImage !== 'none'), branded)
    const layout = await menu.evaluate(el => {
      const rect = el.getBoundingClientRect()
      const left = el.querySelector('nav').getBoundingClientRect()
      const right = el.querySelector('.guga-model-list').getBoundingClientRect()
      return {
        within: rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
        columns: left.width > 75 && left.right <= right.left && right.height > 80,
        clipped: Array.from(el.querySelectorAll('button, section, nav, .guga-model-list, .guga-model-header, .guga-model-footer'))
          .filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.innerText),
      }
    })
    assert.deepEqual(layout, { within: true, columns: true, clipped: [] }, state + ' @ ' + width + ' ' + JSON.stringify(layout))
    await page.screenshot({ path: resolve(output, 'menu-' + state + '-' + colorScheme + '-' + width + '.png') })
  }
  await open('models')
  assert.match(await rows.first().getAttribute('aria-label'), /deepseek-v4-flash · DeepSeek-0.08x-福利/)
  assert.equal(await menu.locator('.guga-model-row[aria-pressed=true]').count(), 1)
  assert.equal(await menu.locator('.guga-model-window').first().innerText(), '1m')
  assert.equal(await rows.first().locator('small').innerText(), '0.08x')
  assert.equal(await trigger.evaluate(el => el.clientHeight < 40), true)
  await capture('guga', true)
  await button(/^GPT( |$)/).first().click()
  assert.deepEqual(await menu.locator('.guga-model-window').allInnerTexts(), ['1.1m', '1.2m'])
  await capture('long', true)
  await button(/^DeepSeek( |$)/).first().click()
  assert.equal(await rows.count(), 4)
  await search.fill('0.8× pro')
  assert.equal(await rows.count(), 1)
  await search.press('ArrowDown')
  assert.equal(await rows.first().evaluate(el => el === document.activeElement), true)
  await page.keyboard.press('ArrowLeft')
  assert.equal(await menu.locator('nav button:focus').count(), 1)
  await page.keyboard.press('ArrowRight')
  assert.equal(await rows.first().evaluate(el => el === document.activeElement), true)
  await page.keyboard.press('Escape')
  assert.equal(await search.inputValue(), '')
  assert.equal(await menu.isVisible(), true)
  await search.fill('missing-model')
  await menu.getByText('没有匹配的模型').waitFor()
  await search.fill('开发环境')
  await menu.getByText(/其他来源有匹配项/).waitFor()
  await button(/^全部来源/).click()
  assert.equal(await rows.count(), 3)
  await button('清空搜索').click()
  await search.fill('flash 福利')
  await search.press('Enter')
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await body.getAttribute('data-selected'), 'guga/DeepSeek-0.08x-福利::deepseek-v4-flash')
  assert.equal(await trigger.evaluate(el => el === document.activeElement), true)
  await trigger.click()
  assert.equal(await effort.count(), 0)
  await search.fill('0.8x pro')
  await rows.first().click()
  await trigger.click()
  assert.equal(await effort.inputValue(), 'high')
  await effort.selectOption('medium')
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await body.getAttribute('data-effort'), 'medium')
  assert.equal(await body.getAttribute('data-selected'), 'guga/DeepSeek-0.8x-破甲::deepseek-v4-pro')
  assert.equal(refreshes, 0)
  assert.equal(reads, 1)
  assert.equal(await body.getAttribute('data-loads'), '0')

  for (const [source, title, query, id, state] of [
    ['官方 API', /DeepSeek V4 Flash · DeepSeek API/, '账号 pro', 'deepseek-account/deepseek-v4-pro', 'official'],
    ['自定义 API', /GPT-4o · 备用线路/, '备用 GPT', 'custom-b/gpt-4o', 'custom'],
  ]) {
    await trigger.click()
    await button(source).click()
    assert.equal(await menu.locator('.guga-model-window').count(), 0)
    assert.match(await rows.first().getAttribute('aria-label'), title)
    await search.fill(query)
    assert.equal(await rows.count(), 1)
    await search.press('Enter')
    await menu.waitFor({ state: 'hidden' })
    assert.equal(await body.getAttribute('data-selected'), id)
    await trigger.click()
    await capture(state, false)
    assert.equal(await effort.inputValue(), 'high')
    await effort.selectOption('medium')
    await menu.waitFor({ state: 'hidden' })
    assert.equal(await body.getAttribute('data-selected'), id)
    assert.equal(await body.getAttribute('data-effort'), 'medium')
    await trigger.click()
    await button('刷新目录').click()
    await menu.getByText('目录已刷新').waitFor()
    assert.equal(await body.getAttribute('data-native'), 'true')
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
  }
  assert.equal(refreshes, 0)
  assert.equal(reads, 1)
  await trigger.click()
  await button('咕嘎 API').click()
  response = 502
  await button('刷新目录').click()
  await menu.getByRole('alert').waitFor()
  assert.equal(await rows.count(), 11)
  assert.equal(refreshes, 1)
  await page.mouse.click(1, 1)
  await menu.waitFor({ state: 'hidden' })
  response = 200
  await open('cold')
  await menu.getByText('暂无模型，请点「刷新目录」。').waitFor()
  assert.equal(refreshes, 1)
  assert.equal(await body.getAttribute('data-loads'), '0')
  await button('刷新目录').click()
  await trigger.filter({ hasText: 'deepseek-v4-pro' }).waitFor()
  assert.equal(refreshes, 2)
  assert.equal(await body.getAttribute('data-loads'), '1')
  assert.equal(await body.getAttribute('data-native'), 'false')
  assert.equal(await effort.inputValue(), 'high')
  await open('blank')
  await search.fill('gpt-5.6-sol')
  await rows.first().click()
  await menu.waitFor({ state: 'hidden' })
  assert.match(await body.getAttribute('data-selected'), /^guga\/.+::gpt-5\.6-sol$/)
  assert.match(await trigger.getAttribute('aria-label'), /gpt-5\.6-sol/)
  for (const level of ['xhigh', 'max']) {
    await trigger.click()
    await effort.selectOption(level)
    await menu.waitFor({ state: 'hidden' })
    assert.equal(await body.getAttribute('data-effort'), level)
    assert.ok((await trigger.getAttribute('aria-label')).endsWith(level))
  }
  await open('models&stale')
  assert.equal(await effort.locator('option:checked').innerText(), '重选力度')
  await effort.selectOption({ value: '' })
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await body.getAttribute('data-effort'), '')
  assert.equal(await body.getAttribute('data-selected'), 'guga/通用::qwen3.5-plus')
  await open('models&reject')
  await rows.first().click()
  await menu.getByRole('alert').waitFor()
  assert.match(await trigger.getAttribute('aria-label'), /deepseek-v4-pro/)
  assert.equal(await rows.first().isEnabled(), true)
  await page.setViewportSize({ width, height: 340 })
  await capture('short', true)
  assert.deepEqual(errors, [])
}

await mkdir(output, { recursive: true })
await build({ root: 'preview', build: { outDir: built, emptyOutDir: false } })
const browser = await chromium.launch({ executablePath: process.env.GUGA_PREVIEW_CHROMIUM })
try {
  for (const colorScheme of ['light', 'dark']) {
    for (const width of [1440, 564, 421, 390, 320]) {
      const page = await browser.newPage({ viewport: { width, height: width < 400 ? 760 : 900 }, colorScheme, hasTouch: width < 400 })
      page.setDefaultTimeout(4500)
      await page.route('https://guga.preview/**', async route => {
        const pathname = new URL(route.request().url()).pathname
        if (pathname === '/guga/status') return route.fulfill({ json: account })
        const file = pathname.startsWith('/assets/') ? resolve(built, 'assets', basename(pathname)) : resolve(built, 'index.html')
        await route.fulfill({ path: file, body: await readFile(file) })
      })
      if (width !== 1440) await checkSettings(page, colorScheme, width)
      await checkMenu(page, colorScheme, width)
      console.log('OK', colorScheme, width)
      await page.close()
    }
  }
} finally {
  await browser.close()
}
