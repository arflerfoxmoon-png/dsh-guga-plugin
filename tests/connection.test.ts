import { describe, expect, it, vi } from 'vitest'
import { Account, affiliateURL } from '../src/host/account.ts'
import { GugaAdapter } from '../src/host/adapter.ts'
import { defaultCurrency, parsePricing } from '../src/host/pricing.ts'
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
  it('waits through the station message envelope and mounts after storing the token', async () => {
    let count = 0
    const fetcher = vi.fn<typeof fetch>(async input => {
      if (String(input).endsWith('/authorize')) return reply({ success: true, data: {
        device_code: 'x'.repeat(43), user_code: 'ABCD-2345',
        verification_uri: baseURL + '/dsh/device', verification_uri_complete: baseURL + '/dsh/device?user_code=ABCD-2345',
        expires_in: 600, interval: 5,
      } })
      count++
      if (count <= 2) return reply({ success: false, message: count === 1 ? 'authorization_pending' : 'slow_down' })
      return reply({ success: true, data: { access_token: fixtureKey, user: { username: 'tester' } } })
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
    expect(intervals).toEqual([5000, 5000, 7000])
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
    key: async () => fixtureKey, routes: async () => routes, endpoint: () => baseURL,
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
