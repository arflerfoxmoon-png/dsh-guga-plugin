import type { Status, Wallet } from '../protocol.ts'
import { GatewayError, numeric, object, payload, requestJSON, str, type Fetch } from './gateway.ts'
import { defaultCurrency, parseSite, type Currency } from './pricing.ts'
import { walletOf } from './telemetry.ts'

type Balance = Pick<Status, 'wallet' | 'accountError'>
type CurrencyReader = () => Promise<Currency>
type Entry = {
  key: string
  controller?: AbortController
  username?: string
  authorization?: { data: Record<string, unknown>; at: number }
  last: Balance
  pending?: Promise<Balance>
  retryAt?: number
}

const hasMetrics = (wallet: Wallet) =>
  wallet.balance !== undefined || wallet.used !== undefined || wallet.requests !== undefined
const denied = (status: number) => status === 401 || status === 403

function describe(error: GatewayError) {
  if (error.status === 401) return '咕嘎授权已失效，请断开后重新连接。'
  if (error.status === 403) return '余额查询被拒绝，请检查令牌权限或 IP 限制。'
  if (error.status === 429) return '余额查询过于频繁，请稍后刷新。'
  if (error.status === 404) return '站点未提供账户余额。'
  if (error.status === 408 || error.kind === 'timeout') return '余额请求超时，请稍后刷新。'
  if (error.kind === 'network') return '无法连接咕嘎，请检查网络。'
  if (error.kind === 'invalid') return '无法识别账户数据，请稍后刷新。'
  if (error.status === 422) return '站点未返回账户数据，请稍后刷新。'
  return '余额刷新失败（' + error.status + '）'
}

export async function readWallet(fetcher: Fetch, baseURL: string, key: string, options: {
  currency?: CurrencyReader; allowSummary?: boolean; signal?: AbortSignal
} = {}): Promise<Wallet> {
  const { currency = async () => defaultCurrency, allowSummary = true, signal } = options
  try {
    const data = payload(await requestJSON(fetcher, baseURL, '/api/dsh/v1/wallet', { key, signal, timeoutMs: 8000 }))
    const rates = object(data.currency)
    const unit = (numeric(rates.quota_per_unit) ?? 0) > 0 && (numeric(rates.usd_exchange_rate) ?? 0) > 0
      ? parseSite(rates).currency : await currency()
    const wallet = walletOf(data, unit)
    if (!hasMetrics(wallet) && !wallet.packages.length && !wallet.subscriptions.length) {
      throw new GatewayError(502, '无法识别账户数据', undefined, 'invalid')
    }
    return { ...wallet, source: 'wallet', updatedAt: Date.now() }
  } catch (error) {
    if (!allowSummary || signal?.aborted || !(error instanceof GatewayError) ||
        !(error.status === 404 || error.status === 408 || error.status >= 500)) throw error
    // Only user_quota describes the account. The outer totals, name and
    // unlimited_quota all belong to the individual API key.
    try {
      const data = payload(await requestJSON(fetcher, baseURL, '/api/usage/token/', { key, signal, timeoutMs: 4000 }))
      const quota = object(data.user_quota)
      const balance = numeric(quota.total_available)
      const used = numeric(quota.total_used)
      if (balance !== undefined || used !== undefined) {
        const wallet = walletOf({ quota: balance, used_quota: used }, await currency())
        return { ...wallet, source: 'usage', updatedAt: Date.now() }
      }
    } catch (fallback) {
      if (fallback instanceof GatewayError && (denied(fallback.status) || fallback.status === 429)) throw fallback
    }
    throw error
  }
}

// A single credential-scoped, in-memory snapshot. Never persist the device
// response, and discard delayed reads when the account changes.
export class AccountWallet {
  private entry?: Entry

  constructor(private readonly fetcher: Fetch, private readonly baseURL: string) {}

  authorize(key: string, user: Record<string, unknown>) {
    this.clear()
    const username = str(user.username ?? user.name) || undefined
    const data = { username, quota: numeric(user.quota), used_quota: numeric(user.used_quota), request_count: numeric(user.request_count) }
    this.entry = { key, username, authorization: { data, at: Date.now() }, last: {} }
  }

  clear() {
    this.entry?.controller?.abort()
    this.entry = undefined
  }

  peek(key: string): Balance {
    return this.entry?.key === key ? this.entry.last : {}
  }

  async read(key: string, currency: CurrencyReader, invalidate: () => void): Promise<Balance> {
    if (this.entry?.key !== key) {
      this.clear()
      this.entry = { key, last: {} }
    }
    const entry = this.entry
    if (entry.pending) return entry.pending
    if (entry.retryAt && entry.retryAt > Date.now()) return entry.last
    entry.controller = new AbortController()
    entry.pending = this.load(entry, currency, entry.controller.signal).then(result => {
      if (entry !== this.entry) throw new GatewayError(409, '咕嘎连接已变更，请重试。')
      if (result.denied) invalidate()
      entry.last = { wallet: result.wallet, accountError: result.accountError }
      return entry.last
    }).finally(() => { entry.pending = undefined; entry.controller = undefined })
    return entry.pending
  }

  private async load(entry: Entry, currency: CurrencyReader, signal: AbortSignal): Promise<Balance & { denied?: boolean }> {
    const { authorization, key } = entry
    // Prefer a complete recent snapshot to a second request for just two fields.
    const previous = entry.last.wallet
    const lastAt = previous?.updatedAt ?? authorization?.at
    const recent = lastAt !== undefined && Date.now() - lastAt < 30_000 && previous?.source !== 'usage' &&
      (previous?.balance !== undefined || authorization?.data.quota !== undefined)
    try {
      const wallet = await readWallet(this.fetcher, this.baseURL, key, { currency, allowSummary: !recent, signal })
      wallet.username ??= entry.username
      entry.username = wallet.username
      entry.authorization = undefined
      return { wallet }
    } catch (error) {
      if (signal.aborted) throw new GatewayError(409, '咕嘎连接已变更，请重试。')
      if (!(error instanceof GatewayError)) throw error
      const accountError = describe(error)
      if (denied(error.status)) {
        entry.authorization = undefined
        entry.username = undefined
        return { accountError, denied: true }
      }
      if (error.status === 429) entry.retryAt = Date.now() + (error.retryAfterMs ?? 15_000)
      let wallet = entry.last.wallet
      if (!wallet && authorization) {
        wallet = walletOf(authorization.data, await currency())
        if (hasMetrics(wallet)) {
          wallet.source = 'authorization'
          wallet.updatedAt = authorization.at
        }
      }
      return { wallet, accountError }
    }
  }
}
