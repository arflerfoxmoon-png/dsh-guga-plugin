import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type { Status } from '../protocol.ts'
import type { Account } from './account.ts'
import type { Updates } from './updates.ts'
import { GatewayError } from './gateway.ts'

type Admission = { peer: { principal: { kind: string } } } | { rejection: number }
type Connection = { admit(request: IncomingMessage): Admission }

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
      kind: 'exact', path: '/guga/' + action,
      async handler(req, res) {
        const connection = ctx.get('connection') as Connection | undefined
        const admitted = connection?.admit?.(req)
        if (!admitted || 'rejection' in admitted) {
          return respond(res, admitted?.rejection ?? 401, { message: '请先连接 DSH。' })
        }
        if (admitted.peer.principal.kind !== 'owner') return respond(res, 403, { message: '此操作仅对 DSH 所有者开放。' })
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
