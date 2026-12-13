import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GugaAdapter } from '../src/host/adapter.ts'
import { Catalog } from '../src/host/pricing.ts'

const origin = 'https://relay.example'
const lifetime = 300_000
const models = (name: string) => Response.json({
  group_refs: { public: '#1' },
  data: [{ model_name: name, enable_groups: ['public'] }],
})
function fixture() {
  const load = vi.fn<(url: string, auth: string | null) => Promise<Response>>()
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    if (String(url).endsWith('/api/status')) return Response.json({ quota_per_unit: 100 })
    return load(String(url), new Headers(init?.headers).get('authorization'))
  })
  const changed = vi.fn<() => void>()
  const catalog = new Catalog(origin, fetcher, lifetime, changed)
  return { load, fetcher, catalog, changed }
}

// Let fetch and Response.json() settle without advancing the cache clock.
const settle = () => new Promise<void>(resolve => setImmediate(resolve))
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }) })
afterEach(() => { vi.useRealTimers() })
const advance = (ms: number) => vi.setSystemTime(Date.now() + ms)

describe('model catalog', () => {
  it('shares cold reads and serves the last good routes while one refresh runs', async () => {
    const { catalog, load, changed } = fixture()
    const first = Promise.withResolvers<Response>()
    const second = Promise.withResolvers<Response>()
    load.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const cold = [catalog.routes('a'), catalog.routes('a')]
    first.resolve(models('one'))
    const [routes, same] = await Promise.all(cold)
    expect(same).toBe(routes)
    expect(await catalog.routes('a')).toBe(routes)
    expect(load).toHaveBeenCalledTimes(1)

    changed.mockClear()
    advance(lifetime)
    const warm = [catalog.routes('a'), catalog.routes('a')]
    const observed = vi.fn()
    void Promise.all(warm).then(observed)
    await settle()
    expect(observed).toHaveBeenCalledWith([routes, routes])
    expect(load).toHaveBeenCalledTimes(2)
    second.resolve(models('two'))
    await settle()
    expect((await catalog.routes('a'))[0].model).toBe('two')
    expect(changed).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('never fetches on listing or model selection, even after expiry; manual refresh deduplicates and recovers', async () => {
    const { catalog, load, fetcher, changed } = fixture()
    const adapter = new GugaAdapter({
      key: async () => 'a', routes: key => catalog.routes(key), cachedRoutes: key => catalog.cachedRoutes(key), endpoint: () => origin,
      disabled: () => [], meta: () => ({}), antiDegrade: () => false, attachments: () => undefined, fetcher,
    })
    load.mockResolvedValueOnce(models('one')).mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValueOnce(models('one'))
    expect(await adapter.listModels('guga')).toEqual([])
    await adapter.resolveModel('guga', 'public::one')
    expect(fetcher).not.toHaveBeenCalled()
    await Promise.all([catalog.refresh('a'), catalog.refresh('a')])
    expect(load).toHaveBeenCalledTimes(1)
    expect(changed).toHaveBeenCalledTimes(1)
    changed.mockClear()
    const initial = await adapter.listModels('guga')
    expect(initial).toHaveLength(1)
    advance(lifetime * 3)
    expect(await adapter.listModels('guga')).toEqual(initial)
    expect(await adapter.resolveModel('guga', initial[0].id)).toEqual(initial[0])
    expect(load).toHaveBeenCalledTimes(1)
    await expect(catalog.refresh('a')).rejects.toMatchObject({ status: 502 })
    advance(10_000)
    expect(await adapter.listModels('guga')).toEqual(initial)
    await expect(catalog.refresh('a')).rejects.toMatchObject({ status: 502 })
    expect(load).toHaveBeenCalledTimes(2)
    advance(5_000)
    await catalog.refresh('a')
    expect(await adapter.listModels('guga')).toEqual(initial)
    expect(load).toHaveBeenCalledTimes(3)
    expect(changed).not.toHaveBeenCalled()
  })

  it('forces a manual refresh inside the TTL and accepts an authoritative empty directory', async () => {
    const { catalog, load } = fixture()
    load.mockResolvedValueOnce(models('one')).mockResolvedValueOnce(Response.json({ data: [] }))
    await catalog.refresh('a')
    expect(catalog.cachedRoutes('a')).toHaveLength(1)
    await catalog.refresh('a')
    expect(catalog.cachedRoutes('a')).toEqual([])
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('rejects an outstanding manual refresh after logout rather than publishing a stale result', async () => {
    const { catalog, load, changed } = fixture()
    const late = Promise.withResolvers<Response>()
    load.mockReturnValueOnce(late.promise)
    const pending = catalog.refresh('a')
    catalog.clear()
    late.resolve(models('late'))
    await expect(pending).rejects.toMatchObject({ status: 409 })
    expect(catalog.cachedRoutes('a')).toEqual([])
    expect(changed).not.toHaveBeenCalled()
  })

  it('ignores late wallet denial for another key, but evicts a matching account', async () => {
    const { catalog, load, changed } = fixture()
    load.mockResolvedValueOnce(models('one'))
    await catalog.refresh('a')
    changed.mockClear()
    catalog.invalidate('old-key')
    expect(catalog.cachedRoutes('a')).toHaveLength(1)
    catalog.invalidate('a')
    expect(catalog.cachedRoutes('a')).toEqual([])
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('backs off after a cold failure and respects Retry-After', async () => {
    const { catalog, load } = fixture()
    load.mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'retry-after': '30' } }))
      .mockResolvedValueOnce(models('recovered'))
    await expect(catalog.routes('a')).rejects.toMatchObject({ status: 429 })
    advance(20_000)
    await expect(catalog.routes('a')).rejects.toMatchObject({ status: 429 })
    expect(load).toHaveBeenCalledTimes(1)
    advance(10_000)
    expect((await catalog.routes('a'))[0].model).toBe('recovered')
  })

  it.each([401, 403])('discards cached data after HTTP %i without a retry storm', async status => {
    const { catalog, load, changed } = fixture()
    load.mockResolvedValueOnce(models('one')).mockResolvedValueOnce(new Response(null, { status }))
    await catalog.routes('a')
    changed.mockClear()
    advance(lifetime)
    await catalog.routes('a')
    await settle()
    expect(catalog.cachedRoutes('a')).toEqual([])
    await expect(catalog.routes('a')).rejects.toMatchObject({ status })
    expect(changed).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('never carries a catalog across credentials, logout or endpoints, even with a late response', async () => {
    const { catalog, load, fetcher, changed } = fixture()
    const late = Promise.withResolvers<Response>()
    load.mockResolvedValueOnce(models('one')).mockReturnValueOnce(late.promise)
      .mockResolvedValueOnce(models('two')).mockResolvedValueOnce(models('other-site'))
      .mockResolvedValueOnce(models('after-logout'))
    await catalog.routes('a')
    changed.mockClear()
    advance(lifetime)
    await catalog.routes('a')
    expect((await catalog.routes('b'))[0].model).toBe('two')
    changed.mockClear()
    late.resolve(models('late'))
    await settle()
    expect((await catalog.routes('b'))[0].model).toBe('two')
    expect(changed).not.toHaveBeenCalled()
    const other = new Catalog('https://other.example', fetcher)
    expect((await other.routes('b'))[0].model).toBe('other-site')
    expect(load).toHaveBeenLastCalledWith('https://other.example/api/dsh/v1/models', 'Bearer b')
    catalog.clear()
    expect(await catalog.routes()).toEqual([])
    expect((await catalog.routes('b'))[0].model).toBe('after-logout')
    expect(load).toHaveBeenCalledTimes(5)
  })
})
