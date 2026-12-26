import { Context } from '@deepseek-ai/cordis'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, expect, it, vi } from 'vitest'
import { apply, inject } from '../src/index.ts'

const roots: Context[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await root.fiber.dispose()
})

// Real Cordis dependency resolution is important here. A mock that calls every
// inject callback unconditionally conceals a missing service on older hosts.
async function host(connection: object, modern = false) {
  const ctx = new Context()
  roots.push(ctx)
  const routes = new Map<string, WebRoute>()
  const readRecord = vi.fn(async () => undefined)
  ctx.provide('llm', {})
  ctx.provide('credentials', { readRecord })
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
