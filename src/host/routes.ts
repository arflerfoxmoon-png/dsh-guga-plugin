import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type { Status } from '../protocol.ts'
import type { Account } from './account.ts'
import type { Updates } from './updates.ts'
import { GatewayError } from './gateway.ts'

type Peer = { principal?: { kind: string }; signal?: AbortSignal }
type Admission = { peer: Peer } | { rejection: number }
type Connection = { admit(request: IncomingMessage): Admission; readonly operator?: Peer }

function ownerRejection(ctx: Context, request: IncomingMessage, peer?: Peer) {
  // 0.3 authenticates required routes before dispatch. Never retry a denied or
  // expired peer against the legacy service.
  if (peer) {
    if (peer.signal?.aborted) return 401
    return peer.principal?.kind === 'owner' ? undefined : 403
  }
  try {
    const connection = ctx.get('connection') as Connection | undefined
    if (typeof connection?.admit !== 'function') return 503
    const admitted = connection.admit(request)
    if (!admitted) return 401
    if ('rejection' in admitted) return admitted.rejection === 403 ? 403 : 401
    const user = admitted.peer
    if (!user || user.signal?.aborted) return 401
    // 0.2.0 has a single operator and no principal. Only accept that exact
    // object after the host's own origin and session checks have succeeded.
    if (user.principal === undefined && user === connection.operator) return
    return user.principal?.kind === 'owner' ? undefined : 403
  } catch {
    return 503
  }
}

function respond(res: ServerResponse, status: number, body: object) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

export function registerRoutes(ctx: Context, account: Account, status: () => Promise<Status>, getUpdates: () => Updates | undefined, refreshModels: () => Promise<void>): void {
  function updater() {
    const service = getUpdates()
    if (!service) throw new GatewayError(503, '当前 DSH 未提供插件管理服务。')
    return service
  }
  const routes = {
    refreshModels,
    checkUpdate: () => updater().run('check'),
    installUpdate: () => updater().run('install'),
    enableUpdates: () => updater().enable(true),
    disableUpdates: () => updater().enable(false),
    status: undefined,
    authorize: async () => { if (await account.key()) throw new GatewayError(409, '请先断开现有连接'); await account.start() },
    cancel: async () => { account.cancel() },
    open: () => account.reopen(),
    logout: () => account.logout(),
  }
  for (const [action, mutate] of Object.entries(routes)) {
    const method = mutate ? 'POST' : 'GET'
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact', path: '/guga/' + action, auth: 'required',
      async handler(req, res, peer) {
        const rejection = ownerRejection(ctx, req, peer)
        if (rejection) {
          const message = rejection === 503 ? 'DSH 身份验证不可用，请检查核心版本。'
            : rejection === 403 ? '此操作仅对 DSH 所有者开放。' : '请先连接 DSH。'
          return respond(res, rejection, { message })
        }
        if (req.method !== method) return respond(res, 405, { message: '请求方法不受支持。' })
        if (req.headers['x-dsh-guga'] !== '1') return respond(res, 403, { message: '请从 DSH 设置页操作。' })
        try {
          await mutate?.()
          if (action === 'refreshModels') return respond(res, 200, { ok: true })
          respond(res, 200, await status())
        } catch (error) {
          if (error instanceof GatewayError) respond(res, error.status, { message: error.message })
          else respond(res, 500, { message: '咕嘎连接操作失败，请重试。' })
        }
      },
    }), 'guga:' + action)
  }
}
