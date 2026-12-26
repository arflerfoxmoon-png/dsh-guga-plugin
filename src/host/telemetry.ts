import { logMoney, type Logs, type Pass, type Usage, type UsageEntry, type UsageTotals, type Wallet } from '../protocol.ts'
import { array, numeric, object, str } from './gateway.ts'
import { yuan, type Currency } from './pricing.ts'

const count = (...values: unknown[]) => values.map(numeric).find(value => value !== undefined)
const amount = (value: unknown, currency: Currency) => {
  const raw = numeric(value)
  return raw === undefined ? undefined : yuan(raw, currency)
}

export function dateText(value: unknown, dateOnly = false) {
  if (typeof value === 'string' && !/^\d{9,13}$/.test(value)) return value
  const timestamp = numeric(value)
  if (timestamp === undefined || timestamp <= 0) return ''
  const date = new Date(timestamp < 1e12 ? timestamp * 1000 : timestamp)
  if (!Number.isFinite(date.valueOf())) return ''
  const stamp = date.toISOString()
  return dateOnly ? stamp.slice(0, 10) : stamp.slice(0, 16).replace('T', ' ') + ' UTC'
}

function passes(data: unknown, currency: Currency, fallback: string): Pass[] {
  return array(data).map((item, index) => {
    const row = { ...object(item), ...object(object(item).subscription), ...object(object(item).package) }
    // The wallet endpoint reports package amounts in the plan's own unit.
    // Older quota fields and subscriptions are denominated in site credits.
    const meter = row.meter ?? row.meter_mode
    const unit = meter === 'images' || meter === 'requests' || meter === 'base_quota' ? meter
      : row.total_amount != null || row.remain_amount != null ? 'units' : 'base_quota'
    const total = count(row.total_amount, row.total_quota, row.quota_total, row.quota_limit, row.amount_total, row.total)
    const used = count(row.used_amount, row.used_quota, row.quota_used, row.amount_used)
    const remaining = count(row.remain_amount, row.remaining_quota, row.quota_remaining, row.remaining, row.remain_quota)
      ?? (used !== undefined && total !== undefined ? Math.max(0, total - used) : undefined)
    const end = row.expires_at ?? row.expired_time ?? row.end_time ?? row.expiry
    const timestamp = numeric(end)
    const endMs = timestamp === undefined ? Date.parse(str(end))
      : timestamp < 1e12 ? timestamp * 1000 : timestamp
    const expired = row.status === 'expired' || (endMs > 0 && endMs <= Date.now())
    return {
      id: String(row.id ?? index), name: str(row.name ?? row.title ?? row.plan_name) || fallback,
      meter: unit, status: row.status === 'stopped' ? 'stopped' : expired ? 'expired' : 'active',
      expiry: dateText(timestamp ?? end, true) || undefined,
      remaining: unit === 'base_quota' ? amount(remaining, currency) : remaining,
      total: unit === 'base_quota' ? amount(total, currency) : total,
    }
  })
}

export function walletOf(data: Record<string, unknown>, currency: Currency): Wallet {
  const row = { ...object(data.user), ...data, ...object(data.wallet) }
  return {
    username: str(object(data.user).username ?? row.username ?? object(data.user).name ?? row.name) || undefined,
    balance: row.unlimited_quota === true ? undefined
      : amount(row.balance_quota ?? row.available_quota ?? row.total_available ?? row.remain_quota ?? row.remaining_quota ?? row.quota ?? row.balance, currency),
    used: amount(row.used_quota ?? row.total_used ?? row.used, currency),
    requests: count(row.request_count, row.requests, row.total_requests),
    packages: passes(row.packages, currency, '套餐'),
    subscriptions: passes(row.subscriptions, currency, '订阅'),
  }
}

function totals(row: Record<string, unknown>, currency: Currency): UsageTotals {
  return {
    cost: amount(row.quota ?? row.cost_quota ?? row.total_quota, currency) ?? 0,
    requests: count(row.requests, row.request_count, row.count, row.total_requests) ?? 0,
    prompt: count(row.prompt_tokens, row.input_tokens, row.prompt) ?? 0,
    completion: count(row.completion_tokens, row.output_tokens, row.completion) ?? 0,
    cached: count(row.cached_tokens, row.cache_tokens, row.cache_read_tokens, row.cached) ?? 0,
  }
}

function series(raw: unknown, currency: Currency, label: (row: Record<string, unknown>) => string): UsageEntry[] {
  return (Array.isArray(raw)
    ? raw.map(item => [label(object(item)), item] as const)
    : Object.entries(object(raw))
  ).map(([name, item]) => ({ label: name || '未知', ...totals(object(item), currency) }))
}

export function usageOf(row: Record<string, unknown>, currency: Currency): Usage {
  const summary = totals(object(row.summary), currency)
  return {
    summary: { ...summary, cacheHitRate: summary.prompt > 0 ? Math.min(100, Math.max(0, summary.cached / summary.prompt * 100)) : 0 },
    byModel: series(row.byModel ?? row.by_model, currency, x => str(x.model ?? x.model_name ?? x.label)),
    byGroup: series(row.byGroup ?? row.by_group, currency, x => str(x.group ?? x.group_name ?? x.label)),
    buckets: array(row.buckets).map(item => {
      const bucket = object(item)
      return {
        time: dateText(bucket.time ?? bucket.timestamp ?? bucket.start ?? bucket.label),
        models: series(bucket.models ?? bucket.by_model ?? (bucket.model ? [bucket] : []), currency, x => str(x.model ?? x.label)),
      }
    }).filter(bucket => bucket.time),
  }
}

export function logsOf(data: Record<string, unknown>, currency: Currency, page: number, pageSize: number): Logs {
  const items = array(data.items ?? data.logs ?? data.rows ?? data.data).map((item, index) => {
    const row = object(item)
    const other = typeof row.other === 'string' ? object(parseOther(row.other)) : object(row.other)
    const { cost, prompt, completion, cached } = totals(row, currency)
    const seconds = numeric(row.use_time)
    return {
      id: String(row.id ?? (page - 1) * pageSize + index),
      time: dateText(row.created_at ?? row.timestamp ?? row.time), model: str(row.model_name ?? row.model),
      group: str(row.group ?? row.group_name), prompt, completion,
      cached: count(row.cached_tokens, other.cache_tokens, other.cached_tokens) ?? cached,
      cost, costText: logMoney(cost),
      elapsedMs: count(row.latency_ms, row.elapsed_ms, row.duration_ms) ?? (seconds === undefined ? undefined : Math.round(seconds * 1000)),
    }
  })
  return { items, page, pageSize, total: count(data.total, data.total_count) ?? items.length }
}

function parseOther(raw: string): unknown {
  try { return JSON.parse(raw) } catch { return undefined }
}
