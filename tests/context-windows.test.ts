import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GugaAdapter } from '../src/host/adapter.ts'
import { ContextWindows } from '../src/host/context-windows.ts'
import { Catalog } from '../src/host/pricing.ts'

let dir: string
const key = 'grant-for-private-user'
const id = 'fast::private-model'
const site = 'example'
const model = (context_length?: number, group = 'fast') => ({
  model_name: 'private-model', enable_groups: [group], context_length,
})
const snapshot = (data: unknown[]) => ({ group_refs: { fast: '#1', public: '#2' }, data })
const files = new Set<ContextWindows>()
function store(siteId = site, path = dir) {
  const windows = new ContextWindows(path, siteId)
  files.add(windows)
  return windows
}
function fixture() {
  const load = vi.fn<() => Promise<Response>>()
  const fetcher = vi.fn<typeof fetch>(async url => String(url).endsWith('/api/status') ? Response.json({}) : load())
  const catalog = new Catalog('https://relay.example', fetcher)
  const windows = catalog.windows = store()
  function refresh(body: unknown, token = key) {
    load.mockResolvedValueOnce(Response.json(body))
    return catalog.refresh(token)
  }
  const adapter = new GugaAdapter({
    key: async () => key, routes: k => catalog.routes(k), cachedRoutes: k => catalog.cachedRoutes(k),
    cachedCaps: (k, route) => catalog.cachedCaps(k, route), endpoint: () => 'https://relay.example',
    disabled: () => [], meta: () => ({}), antiDegrade: () => false, attachments: () => undefined, fetcher,
  })
  return { catalog, windows, refresh, adapter, fetcher, load }
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'guga-windows-'))
  vi.useFakeTimers({ toFake: ['Date'] })
})
afterEach(async () => {
  vi.useRealTimers()
  await Promise.all([...files].map(w => w.settled))
  files.clear()
  await rm(dir, { recursive: true, force: true })
})

it('restores a capacity before the first fetch without exposing grants, models, groups or other accounts', async () => {
  const first = fixture()
  await first.refresh(snapshot([model(1_234_567), model(160_000, 'public')]))
  await first.windows.settled
  first.catalog.clear()
  const persisted = await readFile(join(dir, (await readdir(dir))[0]), 'utf8')
  expect(persisted).not.toMatch(/grant|private-model|fast|public/)
  const { catalog, adapter, fetcher } = fixture()
  const info = await adapter.resolveModel('guga', id)
  expect(info.context?.contextWindow).toBe(1_234_567)
  expect(info.badge?.text).toBe('1.2m')
  expect(await catalog.cachedCaps(key, 'public::private-model')).toMatchObject({ contextWindow: 160_000 })
  expect(await catalog.cachedCaps('other-account', id)).toBeUndefined()
  expect(await catalog.cachedCaps(key, 'different::private-model')).toBeUndefined()
  const other = store('another-site')
  await other.ready
  expect(other.get(key, id)).toBeUndefined()
  expect(await adapter.listModels('guga')).toEqual([])
  expect(fetcher).not.toHaveBeenCalled()
})

it('uses the last observed capacity only for the same route and never extends its age on partial responses', async () => {
  const { refresh, windows } = fixture()
  const start = Date.now()
  await refresh(snapshot([model(1_200_000), model(100_000, 'public')]))
  vi.setSystemTime(start + 6 * 86400_000)
  const [cached] = await refresh(snapshot([model()]))
  expect(cached.meta).toMatchObject({ contextWindow: 1_200_000, contextSource: 'cached' })
  expect(windows.get(key, 'public::private-model')).toBeUndefined()
  await windows.settled
  vi.setSystemTime(start + 7 * 86400_000)
  expect(windows.get(key, id)).toBeUndefined()
  expect((await refresh(snapshot([model()])))[0].meta.contextSource).toBe('estimate')
  expect(windows.get(key, id)).toBeUndefined()
  await refresh(snapshot([model(42_000)]))
  expect(windows.get(key, id)).toMatchObject({ contextWindow: 42_000 })
  await refresh(snapshot([{ ...model(), max_input_tokens: 37_000 }]))
  expect(windows.get(key, id)).toMatchObject({ contextWindow: 37_000 })
  await refresh(snapshot([]))
  expect(windows.get(key, id)).toBeUndefined()
})

it.each([{ data: { renamed: [] } }, { data: [null], group_refs: {} }, { data: [model()] }])(
  'keeps a usable snapshot on malformed responses (%j)', async bad => {
    const { refresh, catalog, windows } = fixture()
    const old = await refresh(snapshot([model(500_000)]))
    await expect(refresh(bad)).rejects.toMatchObject({ status: 502, kind: 'invalid' })
    expect(catalog.cachedRoutes(key)).toBe(old)
    expect(windows.get(key, id)).toMatchObject({ contextWindow: 500_000 })
    vi.setSystemTime(Date.now() + 15_000)
    await refresh({ group_refs: {}, data: [model()] })
    expect(catalog.cachedRoutes(key)).toEqual([])
    expect(windows.get(key, id)).toBeUndefined()
  },
)

it.each([401, 403])('purges cold entries on authorization error %i and never persists estimates', async status => {
  const first = fixture()
  await first.refresh(snapshot([model(55_555)]))
  await first.windows.settled
  const { catalog, windows, load } = fixture()
  load.mockResolvedValueOnce(new Response(null, { status }))
  await expect(catalog.refresh(key)).rejects.toMatchObject({ status })
  await windows.settled
  expect(await catalog.cachedCaps(key, id)).toBeUndefined()
  const restarted = store()
  await restarted.ready
  expect(restarted.get(key, id)).toBeUndefined()
})

it('ignores detached fetches, including on account switches and logout during restoration', async () => {
  const { catalog, refresh, windows, load } = fixture()
  const late = Promise.withResolvers<Response>()
  load.mockReturnValueOnce(late.promise)
  const pending = catalog.refresh('other-account')
  await refresh(snapshot([model(750_000)]))
  late.resolve(Response.json(snapshot([model(32_000)])))
  await expect(pending).rejects.toMatchObject({ status: 409 })
  expect(windows.get(key, id)).toMatchObject({ contextWindow: 750_000 })
  expect(windows.get('other-account', id)).toBeUndefined()
  await windows.settled
  const next = fixture()
  next.catalog.clear(true)
  await next.windows.settled
  expect(await next.catalog.cachedCaps(key, id)).toBeUndefined()
  expect(JSON.parse(await readFile(join(dir, (await readdir(dir))[0]), 'utf8'))).toEqual([])
})

it('treats corrupt, oversized and unavailable local storage as a cache miss', async () => {
  for (const content of ['{', 'null', '[["bad", 123, 0]]', ' '.repeat(700_000)]) {
    await writeFile(join(dir, '.guga-context-example.json'), content)
    const windows = store()
    await windows.ready
    expect(windows.get(key, id)).toBeUndefined()
  }
  const { catalog, refresh } = fixture()
  catalog.windows = store(site, join(dir, 'missing'))
  await refresh(snapshot([model(123_456)]))
  await catalog.windows.settled
  expect(catalog.windows.get(key, id)).toMatchObject({ contextWindow: 123_456 })
})

it('restores confirmed effort controls per route without extending their lifetime or saving defaults inferred offline', async () => {
  const first = fixture()
  const start = Date.now()
  await first.refresh(snapshot([
    { ...model(), reasoning_levels: ['low', 'high', 'xhigh'], default_reasoning_effort: 'xhigh' },
    { ...model(undefined, 'public'), reasoning: false },
  ]))
  await first.windows.settled
  const { adapter, catalog, fetcher, refresh } = fixture()
  const restored = await adapter.resolveModel('guga', id)
  expect(restored.reasoning?.defaultEffort).toBe('xhigh')
  expect(restored.reasoning?.efforts.map(e => e.id)).toEqual(['low', 'high', 'xhigh'])
  expect((await adapter.resolveModel('guga', 'public::private-model')).reasoning).toBeUndefined()
  expect(await catalog.cachedCaps(key, 'public::private-model')).toMatchObject({ reasoning: [] })
  expect(await catalog.cachedCaps('other-key', id)).toBeUndefined()
  expect(fetcher).not.toHaveBeenCalled()
  vi.setSystemTime(start + 6 * 86400_000)
  const [cached] = await refresh(snapshot([model(420_000), { ...model(), model_name: 'gpt-6.3-astra' }]))
  expect(cached.meta).toMatchObject({ reasoningSource: 'cached', defaultReasoning: 'xhigh' })
  expect(await catalog.cachedCaps(key, 'fast::gpt-6.3-astra')).toBeUndefined()
  vi.setSystemTime(start + 8 * 86400_000)
  expect((await catalog.cachedCaps(key, id))?.reasoning).toBeUndefined()
  expect((await catalog.cachedCaps(key, id))?.contextWindow).toBe(420_000)
  const [updated] = await refresh(snapshot([{ ...model(), reasoning_levels: ['low'] }]))
  expect(updated.meta).toMatchObject({ reasoningSource: 'catalog', defaultReasoning: 'low' })
})

it('restores explicit vision decisions per group, expires them independently and replaces them on refresh', async () => {
  const first = fixture()
  const start = Date.now()
  await first.refresh(snapshot([
    { ...model(810_000), input_modalities: ['text', 'image'] },
    { ...model(810_000, 'public'), input_modalities: ['text'] },
  ]))
  await first.windows.settled
  const { adapter, catalog, fetcher, refresh } = fixture()
  expect((await adapter.resolveModel('guga', id)).inputModalities).toEqual(['text', 'image'])
  expect((await adapter.resolveModel('guga', 'public::private-model')).inputModalities).toEqual(['text'])
  expect(await catalog.cachedCaps('other-account', id)).toBeUndefined()
  expect(fetcher).not.toHaveBeenCalled()
  vi.setSystemTime(start + 6 * 86400_000)
  const [saved] = await refresh(snapshot([model(820_000)]))
  expect(saved.meta).toMatchObject({ contextWindow: 820_000, input: ['text', 'image'], inputSource: 'cached' })
  vi.setSystemTime(start + 7 * 86400_000)
  const [expired] = await refresh(snapshot([model()]))
  expect(expired.meta.input).toBeUndefined()
  expect(expired.meta.contextWindow).toBe(820_000)
  const [changed] = await refresh(snapshot([{ ...model(), supports_vision: false }]))
  expect(changed.meta.input).toEqual(['text'])
  expect((await adapter.resolveModel('guga', id)).inputModalities).toEqual(['text'])
})

it('loads 0.3.19 snapshots without treating the missing modality field as a denial', async () => {
  const first = fixture()
  await first.refresh(snapshot([model(888_888)]))
  await first.windows.settled
  const previous = JSON.parse(await readFile(join(dir, (await readdir(dir))[0]), 'utf8'))
  expect(previous[0]).toHaveLength(3)
  const next = fixture()
  expect(await next.catalog.cachedCaps(key, id)).toMatchObject({ contextWindow: 888_888 })
  expect((await next.adapter.resolveModel('guga', id)).inputModalities).toBeUndefined()
})
