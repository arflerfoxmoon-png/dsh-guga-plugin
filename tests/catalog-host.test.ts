import { afterEach, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { GugaAdapter } from '../src/host/adapter.ts'
import { apply } from '../src/index.ts'

const events = vi.hoisted(() => [] as Array<{ event: string }>)
vi.mock('@deepseek-ai/dsh-api-remotes', () => ({ API_REMOTE_FORWARDED_EVENTS: events }))

afterEach(() => { vi.unstubAllGlobals() })

it.each([false, true])('populates the directory on explicit refresh, forwards models-updated: %s', async forwardsModels => {
  events.length = 0
  events.push({ event: 'llm/adapters-updated' })
  if (forwardsModels) events.push({ event: 'llm/models-updated' })
  let adapter!: GugaAdapter
  type Handler = (req: { method: string; headers: Record<string, string> },
    res: { writeHead(status: number): void; end(body: string): void }) => Promise<void>
  let handler!: Handler
  const emit = vi.fn()
  const replace = vi.fn()
  const disposers: Array<() => void> = []
  let identity = 'a'
  let owner = true
  const tools = new Set<string>()
  const context = {
    tools: { register({ name }: { name: string }) {
      tools.add(name)
      return () => tools.delete(name)
    } },
    emit,
    llm: { registerAdapter: (_: string[], instance: GugaAdapter) => {
      adapter = instance
      return Object.assign(() => {}, { replace })
    } },
    credentials: { readRecord: async () => ({ kind: 'grant', payload: { token: identity } }) },
    inject(_deps: string[], mount: (scope: unknown) => void) { mount(context) },
    get: () => ({ admit: () => ({ peer: { principal: { kind: owner ? 'owner' : 'guest' } } }) }),
    effect(setup: () => () => void) { disposers.push(setup()) },
    webServer: { register(route: { path: string; handler: Handler }) {
      if (route.path === '/guga/refreshModels') handler = route.handler
      return () => {}
    } },
  }
  const read = vi.fn<() => Promise<Response>>()
  const fetcher = vi.fn<typeof fetch>(async url => {
    if (url === 'https://relay.example/api/status') return Response.json({})
    if (url === 'https://relay.example/api/dsh/v1/models') return read()
    throw new Error('Unexpected request')
  })
  vi.stubGlobal('fetch', fetcher)
  apply(context as unknown as Context, { baseURL: 'https://relay.example' })
  await vi.waitFor(() => expect(adapter).toBeDefined())
  expect(tools.size).toBe(6)
  expect(tools.has('guga_generate_video')).toBe(true)
  expect(tools.has('guga_video_status')).toBe(true)
  expect(tools.has('guga_generate_image')).toBe(true)
  async function refresh(method = 'POST', marker = '1') {
    let status = 0
    let body = ''
    await handler({ method, headers: { 'x-dsh-guga': marker } }, {
      writeHead: n => { status = n }, end: data => { body = data },
    })
    return { status, body: JSON.parse(body) }
  }
  expect((await refresh('GET')).status).toBe(405)
  expect((await refresh('POST', '')).status).toBe(403)
  owner = false
  expect((await refresh()).status).toBe(403)
  owner = true
  expect(await adapter.listModels('guga')).toEqual([])
  expect(fetcher).not.toHaveBeenCalled()
  read.mockResolvedValueOnce(Response.json({
    group_refs: { fast: '#1' }, group_ratio: { fast: 0.08 }, usable_group: { fast: 'Fast route' },
    data: [{ model_name: 'test-model', enable_groups: ['fast'], context_length: 1_234_567 }],
  })).mockResolvedValueOnce(new Response(null, { status: 502 }))
  const ok = { status: 200, body: { ok: true } }
  expect(await Promise.all([refresh(), refresh()])).toEqual([ok, ok])
  if (forwardsModels) {
    expect(emit).toHaveBeenCalledWith('llm/models-updated', 'guga')
    expect(replace).not.toHaveBeenCalled()
  } else {
    expect(emit).not.toHaveBeenCalled()
    expect(replace).toHaveBeenCalledExactlyOnceWith(['guga'])
  }
  expect(read).toHaveBeenCalledTimes(1)
  expect((await refresh()).status).toBe(502)
  expect(await adapter.listModels('guga')).toMatchObject([{
    id: 'fast::test-model', context: { contextWindow: 1_234_567 }, badge: { text: '0.08x · 1.2m' },
    description: forwardsModels ? 'Fast route' : '咕嘎 API · 0.08x · 1.2m\nFast route',
  }])
  identity = 'b'
  expect(await adapter.listModels('guga')).toEqual([])
  expect(read).toHaveBeenCalledTimes(2)
  for (const dispose of disposers) dispose()
  expect(tools.size).toBe(0)
})
