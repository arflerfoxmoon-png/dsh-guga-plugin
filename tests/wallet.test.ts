import { afterEach, expect, it, vi } from 'vitest'
import { walletOf } from '../src/host/telemetry.ts'
import { defaultCurrency } from '../src/host/pricing.ts'
import { AccountWallet, readWallet } from '../src/host/wallet.ts'

const base = 'https://relay.example'
const key = 'sk-fake-test-key'
const currency = async () => defaultCurrency
const full = () => Response.json({ success: true, data: {
  user: { username: 'reader' }, wallet: { quota: 500000, used_quota: 1000000, request_count: 17 },
  currency: { quota_per_unit: 500000, usd_exchange_rate: 6.8 },
  packages: [{ id: 2, name: '次卡', meter: 'requests', total_amount: 200, used_amount: 32 }],
} })
const failed = (status: number) => new Response(null, { status })
afterEach(() => { vi.useRealTimers() })

it('shows device totals on the first failed read, then refreshes the full account using its own currency', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(failed(500)).mockResolvedValueOnce(full())
    .mockRejectedValueOnce(new Error('network failure'))
  const account = new AccountWallet(fetcher, base)
  const invalidate = vi.fn()
  const rates = vi.fn(currency)
  account.authorize(key, { username: 'reader', quota: 0, used_quota: '500000', request_count: 0, aff_code: 'private' })
  const first = await account.read(key, rates, invalidate)
  expect(first).toMatchObject({ accountError: expect.stringContaining('500'), wallet: {
    source: 'authorization', username: 'reader', updatedAt: expect.any(Number), balance: 0, used: 7.3, requests: 0,
  } })
  expect(JSON.stringify(first)).not.toMatch(/private|sk-fake|aff_code/)
  expect(fetcher).toHaveBeenCalledTimes(1)
  const fresh = await account.read(key, rates, invalidate)
  expect(fresh.accountError).toBeUndefined()
  expect(fresh.wallet).toMatchObject({ source: 'wallet', balance: 6.8, used: 13.6, requests: 17, packages: [{ remaining: 168 }] })
  expect(rates).toHaveBeenCalledTimes(1)
  const offline = await account.read(key, rates, invalidate)
  expect(offline.wallet).toEqual(fresh.wallet)
  expect(offline.accountError).toContain('网络')
  expect(invalidate).not.toHaveBeenCalled()
})

it.each([404, 500, 502, 503, 504])('uses only user_quota for an unavailable wallet (%i), even on unlimited tokens', async status => {
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    expect(init?.redirect).toBe('error')
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ' + key)
    if (url === base + '/api/dsh/v1/wallet') return failed(status)
    expect(url).toBe(base + '/api/usage/token/')
    return Response.json({ code: true, data: { name: 'DSH-Guga', unlimited_quota: true,
      total_available: 9000000, total_used: 100, user_quota: { total_available: 0, total_used: 500000 } } })
  })
  const account = new AccountWallet(fetcher, base)
  const { wallet, accountError } = await account.read(key, currency, vi.fn())
  expect(accountError).toBeUndefined()
  expect(wallet).toMatchObject({ source: 'usage', balance: 0, used: 7.3, requests: undefined, username: undefined })
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect((await account.read(key, currency, vi.fn())).wallet?.balance).toBe(0)
  expect(fetcher).toHaveBeenCalledTimes(4)
})

it('does not mistake a token limit, invalid HTML or an empty wallet for a successful account read', async () => {
  for (const response of [Response.json({ success: true, data: {} }), new Response('<html/>')]) {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(response).mockResolvedValueOnce(Response.json({
      data: { object: 'token_usage', name: 'DSH-Guga', total_available: 500000, total_used: 1000000 },
    }))
    const state = await new AccountWallet(fetcher, base).read(key, currency, vi.fn())
    expect(state.accountError).toContain('无法识别')
    expect(state.wallet).toBeUndefined()
  }
})

it.each([401, 403])('drops previous totals and never retries a rejected account (%i)', async status => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(full()).mockResolvedValueOnce(failed(status))
  const account = new AccountWallet(fetcher, base)
  const invalidate = vi.fn()
  await account.read(key, currency, invalidate)
  const result = await account.read(key, currency, invalidate)
  expect(result.accountError).toContain(status === 401 ? '授权已失效' : '查询被拒绝')
  expect(account.peek(key).wallet).toBeUndefined()
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(invalidate).toHaveBeenCalledTimes(1)
})

it('respects retry-after on a rate-limited wallet without probing other routes', async () => {
  vi.useFakeTimers()
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'retry-after': '60' } }))
    .mockResolvedValueOnce(full())
  const account = new AccountWallet(fetcher, base)
  const read = () => account.read(key, currency, vi.fn())
  expect((await read()).accountError).toContain('过于频繁')
  vi.advanceTimersByTime(59000)
  expect((await read()).accountError).toContain('过于频繁')
  expect(fetcher).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(1000)
  expect((await read()).wallet?.requests).toBe(17)
})

it('recognizes a timeout and prefers a later access rejection over an earlier server error', async () => {
  const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'))
    .mockResolvedValueOnce(failed(503)).mockResolvedValueOnce(failed(401))
  await expect(readWallet(fetcher, base, key, { allowSummary: false })).rejects.toMatchObject({ kind: 'timeout' })
  await expect(readWallet(fetcher, base, key)).rejects.toMatchObject({ status: 401 })
})

it('shares simultaneous reads and discards late results after logout or a credential change', async () => {
  const late = Promise.withResolvers<Response>()
  const fetcher = vi.fn<typeof fetch>().mockReturnValueOnce(late.promise).mockResolvedValueOnce(full())
  const account = new AccountWallet(fetcher, base)
  const read = () => account.read(key, currency, vi.fn())
  const first = read()
  const second = read()
  expect(fetcher).toHaveBeenCalledTimes(1)
  account.clear()
  expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true)
  const current = await account.read('other', currency, vi.fn())
  late.resolve(full())
  await Promise.all([first, second].map(pending => expect(pending).rejects.toMatchObject({ status: 409 })))
  expect(account.peek(key)).toEqual({})
  expect(account.peek('other')).toEqual(current)
  account.clear()
  expect(account.peek('other')).toEqual({})
})

it('keeps image and request packages in native units and calculates only missing amounts', () => {
  const wallet = walletOf({
    user: { username: 'tester' }, wallet: { quota: 500000, used_quota: 1000000, request_count: 12 },
    packages: [
      { id: 1, name: '生图套餐', meter: 'images', total_amount: '60', remain_amount: 0, used_amount: 4, end_time: 1700000000 },
      { id: 2, name: '次卡', meter: 'requests', total_amount: 200, used_amount: '32', end_time: 4102444800000 },
      { id: 3, name: '额度', meter: 'base_quota', total_amount: 500000, remain_amount: 250000 },
      { id: 4, name: '未知计量', total_amount: 30, remain_amount: 15 },
    ],
    subscriptions: [{ id: 1, plan_name: '订阅', quota_limit: 1000000, quota_used: 500000 }],
  }, defaultCurrency)
  expect(wallet).toMatchObject({
    username: 'tester', balance: 7.3, used: 14.6, requests: 12,
    packages: [
      { meter: 'images', remaining: 0, total: 60, status: 'expired' },
      { meter: 'requests', remaining: 168, total: 200, status: 'active' },
      { meter: 'base_quota', total: 7.3, remaining: 3.65 },
      { meter: 'units', total: 30, remaining: 15 },
    ],
    subscriptions: [{ name: '订阅', remaining: 7.3, total: 14.6 }],
  })
})

it('still understands nested quota packages and does not invent a missing balance', () => {
  const { packages } = walletOf({ packages: [
    { package: { title: '旧套餐', total_quota: 500000, used_quota: 550000 } },
    { name: '无数据', status: 'expired' },
  ] }, defaultCurrency)
  expect(packages[0]).toMatchObject({ name: '旧套餐', total: 7.3, remaining: 0 })
  expect(packages[1]).toMatchObject({ remaining: undefined, total: undefined, status: 'expired' })
})

it('distinguishes stopped plans, ISO expiry and open-ended plans', () => {
  const { packages } = walletOf({ packages: [
    { status: 'stopped', remain_amount: 18, end_time: 4102444800 },
    { expiry: '2020-02-10', meter_mode: 'requests', remain_amount: '0' },
    { end_time: '0', total_amount: 30 },
  ] }, defaultCurrency)
  expect(packages).toMatchObject([
    { status: 'stopped', remaining: 18 },
    { status: 'expired', meter: 'requests', expiry: '2020-02-10', remaining: 0 },
    { status: 'active', expiry: undefined },
  ])
})
