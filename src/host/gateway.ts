export type Fetch = typeof fetch

export function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}
export const array = (value: unknown): unknown[] => Array.isArray(value) ? value : []
export const str = (value: unknown): string => typeof value === 'string' ? value : ''
export function numeric(value: unknown): number | undefined {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return
  const number = Number(value)
  return Number.isFinite(number) ? number : undefined
}
export const strings = (value: unknown) => (typeof value === 'string' ? value.split(/[,，]/) : array(value)).map(str).map(x => x.trim()).filter(Boolean)

export class GatewayError extends Error {
  constructor(readonly status: number, message = `咕嘎接口请求失败（HTTP ${status}）`,
    readonly retryAfterMs?: number, readonly kind?: 'network' | 'timeout' | 'invalid') { super(message) }
}

export function isWebURL(url: URL) {
  return url.protocol === 'https:' || (url.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
}

export function endpoint(input: string) {
  try {
    const url = new URL(input.trim())
    if (isWebURL(url) && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/') {
      return url.href.replace(/\/+$/, '')
    }
  } catch { /* Report the same validation error for malformed and unsupported URLs. */ }
  throw new GatewayError(400, '请输入有效的 HTTPS 地址')
}

export async function requestJSON(
  fetcher: Fetch, baseURL: string, path: string,
  options: { key?: string; body?: unknown; signal?: AbortSignal; allowError?: boolean; timeoutMs?: number } = {},
) {
  const headers = new Headers({ accept: 'application/json' })
  if (options.key) headers.set('authorization', 'Bearer ' + options.key)
  if (options.body !== undefined) headers.set('content-type', 'application/json')
  const timeout = AbortSignal.timeout(options.timeoutMs ?? 15_000)
  let response: Response
  try {
    response = await fetcher(baseURL + path, {
      headers, redirect: 'error', method: options.body === undefined ? 'GET' : 'POST',
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal ? AbortSignal.any([timeout, options.signal]) : timeout,
    })
  } catch (error) {
    if (timeout.aborted || (error instanceof Error && error.name === 'TimeoutError')) {
      throw new GatewayError(504, '连接咕嘎接口超时', undefined, 'timeout')
    }
    throw new GatewayError(502, '无法连接咕嘎接口', undefined, 'network')
  }
  if (response.status === 429) {
    const retryAfter = response.headers.get('retry-after')?.trim() ?? ''
    const delay = /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now()
    await response.body?.cancel().catch(() => {})
    throw new GatewayError(429, '咕嘎接口请求过于频繁，请稍后重试',
      Number.isFinite(delay) ? Math.max(0, delay) : undefined)
  }
  if (!response.ok && !options.allowError) {
    await response.body?.cancel().catch(() => {})
    throw new GatewayError(response.status)
  }
  const parsed: unknown = await response.json().catch(() => null)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (timeout.aborted) throw new GatewayError(504, '读取咕嘎接口超时', undefined, 'timeout')
    throw new GatewayError(response.ok ? 502 : response.status, '咕嘎接口返回了无法读取的数据', undefined, 'invalid')
  }
  const json = object(parsed)
  if (!options.allowError && json.success === false) throw new GatewayError(422, '咕嘎接口拒绝了此请求')
  if (!response.ok && options.allowError && !json.error && !json.code && !json.message) throw new GatewayError(response.status)
  return json
}

export function payload(json: Record<string, unknown>) {
  return json.data && typeof json.data === 'object' && !Array.isArray(json.data) ? object(json.data) : json
}

// One slot per catalog instance. Replacing the key detaches any late response;
// no credential or route data is serialized or shared between sites.
export function ttl<K, V>(lifetime: number, read: (key: K) => Promise<V>,
  changed?: (value: V | undefined, previous: V | undefined, key: K) => void) {
  type Entry = {
    key: K
    good?: { value: V; expires: number }
    pending?: Promise<V>
    failure?: { error: unknown; retryAt: number }
  }
  let entry: Entry | undefined
  function slot(key: K) {
    if (!entry || entry.key !== key) entry = { key }
    return entry
  }
  function refresh(current: Entry): Promise<V> {
    if (current.pending) return current.pending
    if (current.failure && current.failure.retryAt > Date.now()) return Promise.reject(current.failure.error)
    const previous = current.good
    current.pending = read(current.key).then(value => {
      if (entry !== current) throw new GatewayError(409, '咕嘎连接已变更，请重试。')
      current.good = { value, expires: Date.now() + lifetime }
      current.failure = undefined
      changed?.(value, previous?.value, current.key)
      return value
    }, (error: unknown) => {
      if (entry === current) {
        const status = error instanceof GatewayError ? error.status : 0
        const retry = error instanceof GatewayError ? error.retryAfterMs ?? 0 : 0
        current.failure = { error, retryAt: Date.now() + Math.max(15_000, retry) }
        // Keep the last successful snapshot only for transient gateway failures.
        if (!(status === 408 || status === 429 || status >= 500)) {
          current.good = undefined
          changed?.(undefined, previous?.value, current.key)
        }
      }
      throw error
    }).finally(() => { current.pending = undefined })
    return current.pending
  }
  return {
    peek(key: K) { return slot(key).good?.value },
    refresh(key: K) { return refresh(slot(key)) },
    get(key: K) {
      const current = slot(key)
      if (!current.good) return refresh(current)
      if (current.good.expires <= Date.now() && (!current.failure || current.failure.retryAt <= Date.now())) {
        void refresh(current).catch(() => {}) // a foreground read still has the last good value
      }
      return Promise.resolve(current.good.value)
    },
    invalidate(key: K) {
      if (!entry || entry.key !== key) return
      const previous = entry.good
      entry = undefined
      changed?.(undefined, previous?.value, key)
    },
    clear() { entry = undefined },
  }
}
