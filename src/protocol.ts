export const PROVIDER = 'guga'
export const DISPLAY_NAME = '咕嘎 API'
export const PATCH_ID = 'ui-guga-provider'
export const BASE_URL = 'https://api.gugugagaapi.xyz'
export const DIRECT_ENDPOINT = 'https://HighSpeed.gugugagaapi.xyz'
export const AUTO_GROUP = 'Auto 智能路由'

/** Counts only. The host never sends session IDs, prompts, timestamps or credentials. */
export type ModelUsage = [provider: string, model: string, count: number][]

export type Range = 'day' | 'week' | 'month'
export type Line = 'cloudflare' | 'direct' | 'custom'
export type Wire = 'chat' | 'responses' | 'anthropic' | 'gemini'
export type Input = 'text' | 'image'
export interface ModelMeta {
  contextWindow?: number
  contextSource?: 'catalog' | 'input' | 'cached' | 'tag' | 'known' | 'estimate' | 'override'
  maxInputTokens?: number
  maxOutputTokens?: number
  maxTokens?: number
  input?: Input[]
  inputSource?: 'catalog' | 'tag' | 'known' | 'cached' | 'override'
  reasoning?: string[]
  reasoningSource?: 'catalog' | 'cached' | 'known' | 'override'
  defaultReasoning?: string
}
export interface ModelRoute {
  id: string
  model: string
  group: string
  category: string
  description: string
  badge: string
  ratio?: number
  tags: string[]
  wire: Wire
  meta: ModelMeta
}
export interface Models {
  routes: ModelRoute[]
  disabled: string[]
  modelMeta: Record<string, ModelMeta>
}
export interface EndpointState {
  baseURL: string
  directEndpoint: string
  directLink: boolean
  customEndpoint: { enabled: boolean; url: string }
  antiDegrade: boolean
}
export interface Latencies {
  cfMs: number | null
  directMs: number | null
  customMs: number | null
}
export interface DeviceCode {
  userCode: string
  url: string
  expiresAt: number
}
export interface Pass {
  id: string
  name: string
  meter?: 'images' | 'requests' | 'base_quota' | 'units'
  remaining?: number
  total?: number
  expiry?: string
  status?: 'active' | 'expired' | 'stopped'
}
export interface Wallet {
  username?: string
  source?: 'wallet' | 'authorization' | 'usage'
  updatedAt?: number
  balance?: number
  used?: number
  requests?: number
  packages: Pass[]
  subscriptions: Pass[]
}
export interface UpdateState {
  current: string
  enabled: boolean
  supported?: boolean
  available?: string
  installed?: string
  message?: string
}
export interface Status extends EndpointState {
  prediction?: boolean
  update?: UpdateState
  connected: boolean
  wallet?: Wallet
  accountError?: string
  authError?: string
  device?: DeviceCode
  announcement?: string
}
export interface UsageTotals {
  cost: number
  requests: number
  prompt: number
  completion: number
  cached: number
}
export interface UsageEntry extends UsageTotals { label: string }
export interface UsageBucket { time: string; models: UsageEntry[] }
export interface Usage {
  summary: UsageTotals & { cacheHitRate: number }
  byModel: UsageEntry[]
  byGroup: UsageEntry[]
  buckets: UsageBucket[]
}
export interface LogRow {
  id: string
  time: string
  model: string
  group: string
  prompt: number
  completion: number
  cached: number
  cost: number
  costText: string
  elapsedMs?: number
}
export interface Logs { items: LogRow[]; total: number; page: number; pageSize: number }
export interface Probe { ok: boolean; elapsedMs: number; message: string }

export const number = (value: number) => value.toLocaleString('zh-CN')
export const money = (value: number, digits = 2) => `¥${value.toFixed(digits)}`
export const logMoney = (value: number) => money(value, Math.abs(value) < 0.1 ? 4 : 2)
export const modelFamily = (name: string) => name.toLowerCase().split('/').at(-1) ?? ''
export const routeId = (group: string, model: string) => `${group}::${model}`
export function splitRoute(id: string) {
  const split = id.indexOf('::')
  return split < 0 ? { group: '', model: id } : { group: id.slice(0, split), model: id.slice(split + 2) }
}
