import { Context } from '@deepseek-ai/cordis'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, inject } from '../src/index.ts'

const roots: Context[] = []
afterEach(async () => {
  vi.unstubAllGlobals()
  for (const root of roots.splice(0)) await root.fiber.dispose()
})

// Real Cordis dependency resolution is important here. A mock that calls every
// inject callback unconditionally conceals a missing service on older hosts.
async function host(connection: object, modern = false, installBundle?: () => Promise<unknown>) {
  const ctx = new Context()
  roots.push(ctx)
  const routes = new Map<string, WebRoute>()
  const readRecord = vi.fn<() => Promise<unknown>>(async () => undefined)
  ctx.provide('llm', {})
  ctx.provide('credentials', { readRecord })
  if (installBundle) {
    ctx.provide('profileContext', { dir: await mkdtemp(join(tmpdir(), 'guga-update-test-')) })
    ctx.provide('pluginManager', { installBundle })
  }
  ctx.provide('webServer', {
    register(route: WebRoute) {
      if (routes.has(route.path)) throw new Error('Duplicate route: ' + route.path)
      routes.set(route.path, route)
      return () => routes.delete(route.path)
    },
  })
  if (modern) ctx.provide('connection.authentication', {})
  ctx.provide('connection', connection)
  const plugin = await ctx.plugin({ inject, apply }, { baseURL: 'https://relay.example' })
  await vi.waitFor(() => expect(routes.has('/guga/status')).toBe(true))
  readRecord.mockClear()

  async function request(path = 'status', peer?: unknown, marker = '1', method = path === 'status' ? 'GET' : 'POST') {
    const route = routes.get('/guga/' + path)!
    expect(route.auth).toBe('required')
    let status = 0
    let body = ''
    await route.handler({ method, headers: { 'x-dsh-guga': marker } } as unknown as IncomingMessage, {
      writeHead(code: number) { status = code },
      end(data: string) { body = data },
    } as unknown as ServerResponse, peer as Parameters<WebRoute['handler']>[2])
    return { status, body: JSON.parse(body) }
  }
  return { plugin, routes, request, readRecord }
}

const owner = { principal: { kind: 'owner' } }
const guest = { principal: { kind: 'guest' } }

it('only serves protected owner GETs for local model usage, independently of the wallet', async () => {
  const { request, readRecord } = await host({}, true)
  expect((await request('modelUsage', guest, '1', 'GET')).status).toBe(403)
  expect((await request('modelUsage', owner, '', 'GET')).status).toBe(403)
  expect((await request('modelUsage', owner, '1', 'POST')).status).toBe(405)
  expect(await request('modelUsage', owner, '1', 'GET')).toEqual({ status: 200, body: { usage: [] } })
  expect(readRecord).not.toHaveBeenCalled()
})

it('checks updates independently of wallet availability while keeping the current account on screen', async () => {
  const fetcher = vi.fn<typeof fetch>(async url => {
    if (String(url).endsWith('/latest')) return Response.json({ tag_name: 'v0.0.1' })
    if (String(url).endsWith('/wallet')) return Response.json({ data: {
      currency: { quota_per_unit: 500000, usd_exchange_rate: 7.3 },
      wallet: { quota: 500000, used_quota: 0, request_count: 2 },
    } })
    throw new Error('unexpected request')
  })
  vi.stubGlobal('fetch', fetcher)
  const { request, readRecord } = await host({}, true, vi.fn())
  readRecord.mockResolvedValue({ kind: 'grant', payload: { token: 'test-only' } })
  const initial = await request('status', owner)
  expect(initial.body.wallet.balance).toBe(7.3)
  const checked = await request('checkUpdate', owner)
  expect(checked.body.wallet).toEqual(initial.body.wallet)
  expect(checked.body.update.message).toContain('最新正式版')
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it.each(['installUpdate', 'enableUpdates'])('returns success when %s unloads its own host context', async action => {
  const bytes = 'local test bundle'
  const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex')
  vi.stubGlobal('fetch', async (url: string) => url.endsWith('/latest')
    ? Response.json({ tag_name: 'v1.0.0', assets: [{ name: 'dsh-guga-plugin-1.0.0.tgz', size: bytes.length, digest }] })
    : new Response(bytes))
  const install = vi.fn(async () => {
    await plugin.dispose()
    return { application: 'applied', changed: true }
  })
  const { request, plugin, routes, readRecord } = await host({}, true, install)
  expect(await request(action, owner)).toMatchObject({
    status: 200, body: { connected: false, update: {
      enabled: action === 'enableUpdates', current: '1.0.0', installed: '1.0.0',
    } },
  })
  expect(install).toHaveBeenCalledTimes(1)
  expect(readRecord).toHaveBeenCalledTimes(1)
  expect(routes.size).toBe(0)
})

it('only recognizes the exact authenticated operator on single-user 0.2.0 hosts', async () => {
  const operator = { id: 'operator' }
  const connection = { operator, admit: vi.fn<() => unknown>(() => ({ peer: operator })) }
  const { request, readRecord } = await host(connection)
  connection.admit.mockReturnValueOnce({ rejection: 401 })
  expect((await request()).status).toBe(401)
  connection.admit.mockReturnValueOnce({ peer: { ...operator } })
  expect((await request()).status).toBe(403)
  expect((await request('status', operator)).status).toBe(403)
  expect(readRecord).not.toHaveBeenCalled()
  expect((await request()).status).toBe(200)
  Object.assign(operator, guest)
  expect((await request()).status).toBe(403)
})

it('registers the 0.2 routes without a split authentication service and keeps settings usable without a manager', async () => {
  const admit = vi.fn(() => ({ peer: owner }))
  const { request, plugin, routes } = await host({ admit })
  expect(await request()).toMatchObject({
    status: 200, body: { connected: false, update: { current: expect.any(String), supported: false, enabled: false } },
  })
  expect((await request('checkUpdate')).status).toBe(503)
  expect((await request('refreshModels')).status).toBe(401)
  expect((await request('status', undefined, '')).status).toBe(403)
  expect((await request('logout', undefined, '1', 'GET')).status).toBe(405)
  expect(admit).toHaveBeenCalledTimes(5)
  await plugin.dispose()
  expect(routes.size).toBe(0)
})

it('uses the admitted 0.3 peer and never retries a guest or expired peer with legacy credentials', async () => {
  const admit = vi.fn(() => ({ peer: owner }))
  const { request, readRecord } = await host({ admit }, true)
  expect((await request('status', guest)).status).toBe(403)
  expect((await request('logout', { ...owner, signal: AbortSignal.abort() })).status).toBe(401)
  expect((await request('enableUpdates', owner, '')).status).toBe(403)
  expect(readRecord).not.toHaveBeenCalled()
  expect((await request('status', owner)).status).toBe(200)
  expect(admit).not.toHaveBeenCalled()
})

it('fails closed on missing, throwing or denied legacy admission', async () => {
  const connection: { admit?: () => unknown } = {}
  const { request, readRecord } = await host(connection)
  expect((await request()).status).toBe(503)
  connection.admit = () => { throw new Error('service unavailable') }
  expect((await request('logout')).status).toBe(503)
  connection.admit = () => ({ rejection: 401 })
  expect((await request()).status).toBe(401)
  connection.admit = () => ({ rejection: 403 })
  expect((await request()).status).toBe(403)
  connection.admit = () => ({ peer: guest })
  expect((await request('logout')).status).toBe(403)
  expect(readRecord).not.toHaveBeenCalled()
})
