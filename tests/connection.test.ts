import { describe, expect, it, vi } from 'vitest'
import { Account, affiliateURL } from '../src/host/account.ts'
import { GugaAdapter } from '../src/host/adapter.ts'
import { defaultCurrency, parsePricing } from '../src/host/pricing.ts'
import { catalogPage } from '../src/host/catalog-tool.ts'
import { generateImage } from '../src/host/image-tool.ts'
import type { GenerateOptions } from '@deepseek-ai/dsh-llm'

const baseURL = 'https://guga.example'
const fixtureKey = 'sk-fake-device-token-0000'
async function collect<T>(stream: AsyncIterable<T>) {
  const chunks: T[] = []
  for await (const chunk of stream) chunks.push(chunk)
  return chunks
}

const reply = (body: object) => Response.json(body)

describe('Guga device authorization', () => {
  it('honors an empty 429 and device polling responses before storing the token', async () => {
    let count = 0
    const fetcher = vi.fn<typeof fetch>(async input => {
      if (String(input).endsWith('/authorize')) return reply({ success: true, data: {
        device_code: 'x'.repeat(43), user_code: 'ABCD-2345',
        verification_uri: baseURL + '/dsh/device', verification_uri_complete: baseURL + '/dsh/device?user_code=ABCD-2345',
        expires_in: 600, interval: 5,
      } })
      count++
      if (count === 1) return new Response(null, { status: 429, headers: { 'Retry-After': '12' } })
      if (count <= 3) return reply({ success: false, message: count === 2 ? 'authorization_pending' : 'slow_down' })
      return reply({ success: true, data: { access_token: fixtureKey, user: {
        username: 'tester', quota: 500000, used_quota: 0, request_count: 10,
      } } })
    })
    const intervals: number[] = []
    const changes: string[] = []
    const account = new Account({
      baseURL, fetcher, readKey: async () => undefined,
      saveKey: async key => { expect(key).toBe(fixtureKey); changes.push('stored') },
      deleteKey: async () => {},
      onChange: connected => { changes.push(connected ? 'mounted' : 'unmounted') },
      open: async () => {},
      wait: async milliseconds => { intervals.push(milliseconds ?? 0); return undefined as never },
    })
    const pending = await account.start()
    expect(pending.url).toBe(baseURL + '/dsh/device?user_code=ABCD-2345')
    expect(pending).not.toHaveProperty('code')
    await vi.waitFor(() => expect(changes).toEqual(['stored', 'mounted']))
    expect(intervals).toEqual([5000, 12000, 5000, 7000])
    fetcher.mockResolvedValueOnce(new Response(null, { status: 503 }))
    const result = await account.wallet.read(fixtureKey, async () => defaultCurrency, vi.fn())
    expect(result.wallet).toMatchObject({ source: 'authorization', username: 'tester', balance: 7.3, used: 0, requests: 10 })
    expect(JSON.stringify(result)).not.toContain(fixtureKey)
    await account.logout()
    expect(account.wallet.peek(fixtureKey)).toEqual({})
  })

  it('rejects another origin or a non-authorization page', () => {
    expect(() => affiliateURL('https://other.example/dsh/device', baseURL)).toThrow()
    expect(() => affiliateURL(baseURL + '/sign-in', baseURL)).toThrow()
  })
})

it('advertises only usable groups and streams against the selected group with the bare model id', async () => {
  const routes = parsePricing({
    data: [{ model_name: 'gpt-4o-mini', enable_groups: ['default', 'private'], supported_endpoint_types: ['openai'] }],
    group_refs: { default: '#2' }, auto_groups: ['unrelated'],
  }, defaultCurrency)
  expect(routes.map(route => route.id)).toEqual(['default::gpt-4o-mini'])

  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    expect(url).toBe(baseURL + '/v1/chat/completions')
    expect(new Headers(init?.headers).get('x-guga-group')).toBe('#2')
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ' + fixtureKey)
    expect(JSON.parse(String(init?.body))).toMatchObject({ model: 'gpt-4o-mini', stream: true })
    return new Response('data: {"choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":"stop"}],"usage":{"prompt_tokens":12,"completion_tokens":4,"total_tokens":16}}\n\ndata: [DONE]\n\n', {
      headers: { 'content-type': 'text/event-stream' },
    })
  })
  const adapter = new GugaAdapter({
    key: async () => fixtureKey, routes: async () => routes, cachedRoutes: () => routes, endpoint: () => baseURL,
    disabled: () => [], meta: () => ({}), antiDegrade: () => false, attachments: () => undefined, fetcher,
  })
  const options = {
    provider: 'guga', model: routes[0].id, messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
  } satisfies GenerateOptions
  const chunks = await collect(adapter.stream(options))
  expect(chunks).toContainEqual(expect.objectContaining({
    type: 'block-end', block: { type: 'text', text: 'ok' },
  }))
  expect(chunks).toContainEqual({ type: 'usage', usage: { inputTokens: 12, outputTokens: 4, totalTokens: 16 } })
  expect(JSON.parse(JSON.stringify(chunks))).toStrictEqual(chunks)
  expect(chunks.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'stop' } })
  await expect(collect(adapter.stream({ ...options, model: 'private::gpt-4o-mini' }))).rejects.toThrow()
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it('lists exact child routes with group-adjusted prices without inventing a fixed price for Auto or dynamic billing', () => {
  const routes = parsePricing({
    data: [
      { model_name: 'deepseek-v4-pro', enable_groups: ['福利', '破甲', '私有'],
        model_ratio: 2, completion_ratio: 4, cache_ratio: .1 },
      { model_name: 'dynamic', enable_groups: ['福利'], model_ratio: 0, billing_mode: 'tiered_expr',
        billing_expr: 'tier("low", p * 1)' },
    ],
    group_refs: { 福利: '#8', 破甲: '#9' }, group_ratio: { 福利: .08, 破甲: .8 },
    auto_groups: ['福利', '破甲'],
  }, defaultCurrency)
  expect(catalogPage(routes, { group: '福利', model: 'deepseek' })).toMatchObject({
    provider: 'guga', total: 1,
    models: [{ id: '福利::deepseek-v4-pro', groupRatio: .08,
      pricing: { kind: 'per_million_tokens', currency: 'USD', input: .32, output: 1.28, cacheRead: .032 } }],
  })
  expect(catalogPage(routes, { group: '破甲', model: 'deepseek' })).toMatchObject({
    models: [{ id: '破甲::deepseek-v4-pro', groupRatio: .8, pricing: { input: 3.2 } }],
  })
  expect(catalogPage(routes, { group: 'Auto', model: 'deepseek' })).toMatchObject({
    models: [{ pricing: { kind: 'auto', groups: ['福利', '破甲'] } }],
  })
  expect(catalogPage(routes, { group: '福利', model: 'dynamic' })).toMatchObject({
    models: [{ pricing: { kind: 'dynamic', mode: 'tiered_expr', expression: 'tier("low", p * 1)' } }],
  })
  expect(catalogPage(routes, { group: '私有' })).toMatchObject({ total: 0 })
})

it('uses the saved account and the exact image group, without advertising images as chat models', async () => {
  const route = '图片分组::gpt-image-2'
  const routes = parsePricing({
    data: [{ model_name: 'gpt-image-2', enable_groups: ['图片分组'], supported_endpoint_types: ['image-generation'],
      quota_type: 1, model_price: .02 }],
    group_ratio: { 图片分组: 1 }, group_refs: { 图片分组: '#7' }, auto_groups: ['图片分组'],
  }, defaultCurrency)
  expect(catalogPage(routes, { kind: 'image' })).toMatchObject({
    models: [{ id: route, pricing: { kind: 'per_request', usdPerRequest: .02 } }],
  })
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    expect(url).toBe(baseURL + '/v1/images/generations')
    expect(new Headers(init?.headers).get('x-guga-group')).toBe('#7')
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ' + fixtureKey)
    expect(JSON.parse(String(init?.body))).toEqual({ model: 'gpt-image-2', prompt: 'test image', n: 1, response_format: 'b64_json' })
    return Response.json({ data: [{ url: 'https://cdn.example/image.png' }] }, { headers: { 'x-oneapi-request-id': 'req-guga-test' } })
  })
  const bytes = Buffer.from('89504e470d0a1a0a', 'hex')
  const attachment = { mediaType: 'image/png', bytes: bytes.length }
  const getImage = vi.fn(async (_url: URL) => bytes)
  const attachments = { saveImage: vi.fn(async () => attachment as never), saveFile: vi.fn() }
  const adapter = new GugaAdapter({
    key: async () => fixtureKey, routes: async () => routes, cachedRoutes: () => routes, endpoint: () => baseURL,
    disabled: () => [], meta: () => ({}), antiDegrade: () => false, attachments: () => undefined, fetcher,
  })
  expect(await adapter.listModels('guga')).toEqual([])
  const signal = new AbortController().signal
  await expect(generateImage(fetcher, baseURL, fixtureKey, routes, attachments, '私人组::gpt-image-2', 'test image', signal))
    .rejects.toThrow('路由不可用')
  expect(await generateImage(fetcher, baseURL, fixtureKey, routes, attachments, route, 'test image', signal, {}, undefined, getImage))
    .toMatchObject({ group: '图片分组', model: 'gpt-image-2', attachment, requestId: 'req-guga-test' })
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(String(getImage.mock.calls[0]?.[0])).toBe('https://cdn.example/image.png')
  expect(attachments.saveImage).toHaveBeenCalledOnce()
})
it.each([200, 404, 429])('prefers Responses on generic GPT routes (HTTP %i)', async status => {
  const routes = parsePricing({
    data: [{ model_name: 'gpt-6.3-astra', enable_groups: ['default'], supported_endpoint_types: ['openai'] }],
    group_refs: { default: '#2' },
  }, defaultCurrency)
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    const body = JSON.parse(String(init?.body))
    expect(new Headers(init?.headers).get('x-guga-group')).toBe('#2')
    if (url === baseURL + '/v1/responses') {
      expect(body.input).toBeDefined()
      if (status !== 200) return new Response('{}', { status })
      return new Response('data: {"type":"response.output_text.delta","delta":"ok"}\n\ndata: {"type":"response.completed","response":{"status":"completed"}}\n\n', { headers: { 'content-type': 'text/event-stream' } })
    }
    expect(url).toBe(baseURL + '/v1/chat/completions')
    expect(body.messages).toBeDefined()
    return new Response('data: {"choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
  })
  const adapter = new GugaAdapter({
    key: async () => fixtureKey, routes: async () => routes, cachedRoutes: () => routes, endpoint: () => baseURL,
    disabled: () => [], meta: () => ({}), antiDegrade: () => false, attachments: () => undefined, fetcher,
  })
  const result = collect(adapter.stream({ provider: 'guga', model: routes[0].id,
    messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }] }))
  if (status === 429) await expect(result).rejects.toThrow()
  else expect(await result).toContainEqual(expect.objectContaining({ type: 'block-end', block: { type: 'text', text: 'ok' } }))
  expect(fetcher).toHaveBeenCalledTimes(status === 404 ? 2 : 1)
})

it.each([
  [403, 'Account cannot use the requested routing group', 'UNKNOWN_MODEL', 1],
  [400, 'Invalid X-Guga-Group header', 'UNKNOWN_MODEL', 1],
  [401, 'Invalid API key', 'AUTH', 0],
  [403, 'Forbidden', 'INVALID_REQUEST', 0],
  [403, 'Insufficient quota', 'QUOTA', 0],
] as const)('handles HTTP %i %s without replaying generation', async (status, message, code, refreshes) => {
  const routes = parsePricing({
    data: [{ model_name: 'gpt-6.3-astra', enable_groups: ['GPT-0.12x'], supported_endpoint_types: ['responses'] }],
    group_refs: { 'GPT-0.12x': '#4' },
  }, defaultCurrency)
  const refreshRoutes = vi.fn(async () => routes)
  const fetcher = vi.fn<typeof fetch>(async (_, init) => {
    expect(new Headers(init?.headers).get('x-guga-group')).toBe('#4')
    return Response.json({ error: { message } }, { status })
  })
  const adapter = new GugaAdapter({
    key: async () => fixtureKey, routes: async () => routes, cachedRoutes: () => routes, refreshRoutes,
    endpoint: () => baseURL, disabled: () => [], meta: () => ({}), antiDegrade: () => false,
    attachments: () => undefined, fetcher,
  })
  await expect(collect(adapter.stream({
    provider: 'guga', model: routes[0].id, messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
  }))).rejects.toMatchObject({ failure: { code, status } })
  expect(refreshRoutes).toHaveBeenCalledTimes(refreshes)
  expect(fetcher).toHaveBeenCalledTimes(1)
})
