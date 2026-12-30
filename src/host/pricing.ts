import { isDeepStrictEqual } from 'node:util'
import { AUTO_GROUP, money, routeId, type ModelRoute } from '../protocol.ts'
import { modelCaps, readMeta, wireFor } from './model-caps.ts'
import type { ContextWindows } from './context-windows.ts'
import { array, GatewayError, numeric, object, payload, requestJSON, str, strings, ttl, type Fetch } from './gateway.ts'

export interface Currency { quotaPerUnit: number; exchangeRate: number; displayType: string }
export interface Site { currency: Currency; announcement?: string }
export type RoutePricing =
  | { kind: 'per_request'; usdPerRequest?: number }
  | { kind: 'per_million_tokens'; currency: 'USD'; input?: number; output?: number; cacheRead?: number; cacheWrite?: number }
  | { kind: 'dynamic'; mode: string; expression?: string }
  | { kind: 'auto'; groups: string[] }
  | { kind: 'unavailable' }

export type ImageWire = 'openai-image' | 'gemini-image' | 'gemini-chat-image' | 'novelai-image'
export interface PricingRoute extends ModelRoute { chatFallback?: boolean; groupRef?: string; pricing: RoutePricing; imageWire?: ImageWire; video?: boolean }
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

function routePricing(row: Record<string, unknown>, ratio: number | undefined): RoutePricing {
  const mode = str(row.billing_mode)
  if (mode && mode !== 'ratio') {
    return { kind: 'dynamic', mode, expression: str(row.billing_expr).slice(0, 2000) || undefined }
  }
  if (array(row.billing_plugin_variants).length) return { kind: 'dynamic', mode: 'plugin_variant' }
  if (ratio === undefined) return { kind: 'unavailable' }
  const fixed = numeric(row.model_price)
  if (numeric(row.quota_type) === 1) {
    return { kind: 'per_request', usdPerRequest: fixed === undefined ? undefined : fixed * ratio }
  }
  const modelRatio = numeric(row.model_ratio)
  if (modelRatio === undefined) return { kind: 'unavailable' }
  const input = modelRatio * 2 * ratio
  const scaled = (coefficient: unknown) => {
    const value = numeric(coefficient)
    return value === undefined ? undefined : Number((input * value).toPrecision(12))
  }
  return {
    kind: 'per_million_tokens', currency: 'USD', input: Number(input.toPrecision(12)),
    output: scaled(row.completion_ratio), cacheRead: scaled(row.cache_ratio), cacheWrite: scaled(row.create_cache_ratio),
  }
}

export function parsePricing(body: unknown, currency: Currency, previous?: (id: string) => number | undefined): PricingRoute[] {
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
    const endpoints = strings(row.supported_endpoint_types)
    const family = model.toLowerCase().split('/').at(-1) ?? ''
    const video = family === 'minimax-h3-lh'
    const imageWire: ImageWire | undefined = /^nai-diffusion-/.test(family) ? 'novelai-image'
      : /^gemini-nano-banana-/.test(family) || (/^gemini-.*-image(?:-|$)/.test(family) && strings(row.enable_groups).includes('Nano-Banana-按次')) ? 'gemini-chat-image'
      : /^gemini-.*-image(?:-|$)/.test(family) ? (endpoints.includes('openai') && !endpoints.includes('gemini') ? 'gemini-chat-image' : 'gemini-image')
      : endpoints.includes('image-generation') || /^gpt-image-/.test(family) ? 'openai-image' : undefined
    if (!model || (!video && !imageWire && ((endpoints.length && endpoints.every(e => e === 'image-edit')) ||
        /^(image|video|audio|embedding|rerank|speech)/.test(kind) ||
        /(?:^|[/-])(embedding|rerank|whisper|tts|dall-e|midjourney|imagen|sora|veo)(?:[/-]|$)|^gpt-image/i.test(model)))) continue
    const enabled = strings(row.enable_groups)
    const groups = enabled.includes('all') ? Object.keys(refs) : enabled.filter(group => groupRef(refs[group]))
    if (!groups.length) continue
    const tags = strings(row.tags)
    const reported = readMeta(row)
    const wire = wireFor(model, row.api_style ?? row.wire_protocol, row.supported_endpoint_types)
    for (const group of !video && !imageWire && hasRefs && autoGroups.some(group => groups.includes(group)) ? [...groups, AUTO_GROUP] : groups) {
      const auto = group === AUTO_GROUP
      const ratio = numeric(ratios[group])
      const pricing: RoutePricing = auto
        ? { kind: 'auto', groups: autoGroups.filter(g => groups.includes(g)) } : routePricing(row, ratio)
      const badge = auto ? 'Auto'
        : pricing.kind === 'per_request' && pricing.usdPerRequest !== undefined
          ? money(pricing.usdPerRequest * currency.exchangeRate, pricing.usdPerRequest * currency.exchangeRate < 0.1 ? 4 : 2) + '/次'
          : ratio !== undefined ? ratio.toLocaleString('en-US', { maximumFractionDigits: 4 }) + 'x' : '—'
      const id = routeId(group, model)
      const saved = !reported.contextWindow && !reported.maxInputTokens ? previous?.(id) : undefined
      const meta = modelCaps(model, tags, reported, undefined, undefined, saved)
      routes.set(id, {
        id, model, group, category: auto ? '智能路由' : categories.get(group) ?? '',
        description: auto ? autoGroups.filter(g => groups.includes(g)).join(' / ') : str(descriptions[group]),
        chatFallback: wire === 'responses' && !row.api_style && !row.wire_protocol &&
          endpoints.some(key => ['openai', 'chat', 'chat-completions'].includes(key.toLowerCase())),
        ratio, badge, tags, meta, wire, pricing, imageWire, ...(video && { video }), groupRef: auto ? 'auto' : groupRef(refs[group]),
      })
    }
  }
  return [...routes.values()]
}

export class Catalog {
  windows?: ContextWindows
  private readonly siteCache
  private readonly pricingCache
  constructor(baseURL: string, fetcher: Fetch, lifetime = 300_000, notify?: () => void) {
    this.siteCache = ttl(lifetime, async (_: null) =>
      parseSite(await requestJSON(fetcher, baseURL, '/api/status', { timeoutMs: 4000 })))
    this.pricingCache = ttl(lifetime, async (key: string | undefined) => {
      if (!key) return []
      const [body, currency] = await Promise.all([
        requestJSON(fetcher, baseURL, '/api/dsh/v1/models', { key }),
        this.currency(),
      ])
      const data = { ...body, ...payload(body) }
      const rows = Array.isArray(body.data) ? body.data : data.models ?? data.data
      // A malformed success response must not replace the last usable snapshot.
      // An explicitly empty catalog or empty set of group grants is legitimate.
      if (!Array.isArray(rows) || (rows.length && (!data.group_refs || typeof data.group_refs !== 'object'
        || Array.isArray(data.group_refs) || !rows.some(row => str(object(row).model_name ?? object(row).model).trim())))) {
        throw new GatewayError(502, '咕嘎模型目录格式异常', undefined, 'invalid')
      }
      const windows = this.windows
      await windows?.ready
      return parsePricing(body, currency, windows && (id => windows.get(key, id)))
    }, (next, previous, key) => {
      if (key) void this.windows?.replace(key, next ?? [])
      if (!isDeepStrictEqual(next, previous)) notify?.()
    })
  }
  site() { return this.siteCache.get(null) }
  async currency() { return (await this.site().catch(() => undefined))?.currency ?? defaultCurrency }
  // Host UI reads, including DSH's automatic reloads, are strictly local.
  cachedRoutes(key?: string) { return this.pricingCache.peek(key) ?? [] }
  async cachedWindow(key: string, id: string) {
    const windows = this.windows
    await windows?.ready
    return windows?.get(key, id)
  }
  invalidate(key: string) { this.pricingCache.invalidate(key) }
  refresh(key: string) { return this.pricingCache.refresh(key) }
  routes(key?: string) { return this.pricingCache.get(key) }
  clear(logout = false) {
    this.siteCache.clear()
    this.pricingCache.clear()
    if (logout) void this.windows?.replace('', [])
  }
}
