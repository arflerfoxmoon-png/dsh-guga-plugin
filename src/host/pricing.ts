import { AUTO_GROUP, money, routeId, type ModelRoute } from '../protocol.ts'
import { modelCaps, readMeta, wireFor } from './model-caps.ts'
import { array, numeric, object, payload, requestJSON, str, strings, ttl, type Fetch } from './gateway.ts'

export interface Currency { quotaPerUnit: number; exchangeRate: number; displayType: string }
export interface Site { currency: Currency; announcement?: string }
export interface PricingRoute extends ModelRoute { groupRef?: string }
export const defaultCurrency: Currency = { quotaPerUnit: 500_000, exchangeRate: 7.3, displayType: 'CNY' }
export const yuan = (quota: number, currency: Currency) => quota / currency.quotaPerUnit * currency.exchangeRate

export function parseSite(body: unknown): Site {
  const data = payload(object(body))
  const first = array(data.announcements)[0]
  return {
    currency: {
      quotaPerUnit: Math.max(1, numeric(data.quota_per_unit) ?? defaultCurrency.quotaPerUnit),
      exchangeRate: numeric(data.usd_exchange_rate) && Number(data.usd_exchange_rate) > 0
        ? Number(data.usd_exchange_rate) : defaultCurrency.exchangeRate,
      displayType: str(data.quota_display_type) || defaultCurrency.displayType,
    },
    announcement: str(first) || str(object(first).content ?? object(first).title) || undefined,
  }
}

export function groupRef(value: unknown): string | undefined {
  const ref = typeof value === 'number' ? String(value) : str(value)
  return /^#?\d+$/.test(ref) ? '#' + ref.replace(/^#/, '') : undefined
}
export const groupHeaders = (ref?: string): Record<string, string> => ref ? { 'X-Guga-Group': ref } : {}

function categoryLabels(value: unknown) {
  const labels = new Map<string, string>()
  for (const [name, entry] of Object.entries(object(value))) {
    if (typeof entry === 'string') labels.set(name, entry)
    else for (const group of strings(Array.isArray(entry) ? entry : object(entry).groups)) labels.set(group, name)
  }
  for (const item of array(value)) {
    const row = object(item)
    const name = str(row.label ?? row.name)
    for (const group of strings(row.groups)) if (name) labels.set(group, name)
  }
  return labels
}

export function parsePricing(body: unknown, currency: Currency): PricingRoute[] {
  const outer = object(body)
  const data = { ...outer, ...payload(outer) }
  const rows = array(Array.isArray(outer.data) ? outer.data : data.models ?? data.data)
  const refs = object(data.group_refs)
  const ratios = object(data.group_ratio)
  const descriptions = object(data.usable_group)
  const categories = categoryLabels(data.group_categories)
  const hasRefs = data.group_refs !== null && typeof data.group_refs === 'object' && !Array.isArray(data.group_refs)
  const autoGroups = strings(data.auto_groups)
  const routes = new Map<string, PricingRoute>()
  for (const item of rows) {
    const row = object(item)
    const model = str(row.model_name ?? row.model).trim()
    const kind = str(row.output_type ?? row.model_type).toLowerCase()
    if (!model || /^(image|video|audio|embedding|rerank|speech)/.test(kind) ||
        /(?:^|[/-])(embedding|rerank|whisper|tts|dall-e|midjourney|imagen|sora|veo)(?:[/-]|$)|^gpt-image/i.test(model)) continue
    const enabled = strings(row.enable_groups)
    const groups = enabled.includes('all') ? Object.keys(refs) : enabled.filter(group => groupRef(refs[group]))
    if (!groups.length) continue
    const tags = strings(row.tags)
    const meta = modelCaps(model, tags, readMeta(row))
    const wire = wireFor(model, row.api_style ?? row.wire_protocol, row.supported_endpoint_types)
    for (const group of hasRefs && autoGroups.some(group => groups.includes(group)) ? [...groups, AUTO_GROUP] : groups) {
      const auto = group === AUTO_GROUP
      const ratio = numeric(ratios[group])
      const price = numeric(row.model_price)
      const badge = auto ? 'Auto' : ratio === 0 ? 'FREE / 0x'
        : numeric(row.quota_type) === 1 && price !== undefined ? money(price * (ratio ?? 1) * currency.exchangeRate) + '/次'
        : ratio !== undefined ? ratio.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 4 }) + 'x' : '—'
      const id = routeId(group, model)
      routes.set(id, {
        id, model, group, category: auto ? '智能路由' : categories.get(group) ?? '',
        description: auto ? autoGroups.filter(g => groups.includes(g)).join(' / ') : str(descriptions[group]),
        ratio, badge, tags, meta, wire, groupRef: auto ? 'auto' : groupRef(refs[group]),
      })
    }
  }
  return [...routes.values()]
}

export class Catalog {
  private readonly siteCache
  private readonly pricingCache
  constructor(baseURL: string, fetcher: Fetch, lifetime = 300_000) {
    this.siteCache = ttl(lifetime, async (_: null) => parseSite(await requestJSON(fetcher, baseURL, '/api/status')))
    this.pricingCache = ttl(lifetime, async (key: string | undefined) => {
      if (!key) return []
      const [body, currency] = await Promise.all([
        requestJSON(fetcher, baseURL, '/api/dsh/v1/models', { key }),
        this.currency(),
      ])
      return parsePricing(body, currency)
    })
  }
  site() { return this.siteCache.get(null) }
  async currency() { return (await this.site().catch(() => undefined))?.currency ?? defaultCurrency }
  routes(key?: string) { return this.pricingCache.get(key) }
  clear() { this.siteCache.clear(); this.pricingCache.clear() }
}
