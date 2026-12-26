import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Updates, type Manager } from './host/updates.ts'
import type { Context } from '@deepseek-ai/cordis'
import { API_REMOTE_FORWARDED_EVENTS } from '@deepseek-ai/dsh-api-remotes'
import { credentialKey } from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-attachment'
import type { AdapterRegistrationHandle } from '@deepseek-ai/dsh-llm'
import z from '@deepseek-ai/schemastery'
import { BASE_URL, DIRECT_ENDPOINT, PROVIDER, type Status } from './protocol.ts'
import { Account, openInSystemBrowser, readWallet } from './host/account.ts'
import { GugaAdapter } from './host/adapter.ts'
import { registerCatalogTool } from './host/catalog-tool.ts'
import { endpoint, GatewayError, object, str } from './host/gateway.ts'
import { registerImageTool } from './host/image-tool.ts'
import { Catalog } from './host/pricing.ts'
import { walletOf } from './host/telemetry.ts'
import { registerRoutes } from './host/routes.ts'

export const name = 'guga'
export const inject = ['llm', 'credentials']
const version: string = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version

export const Config = z.object({ baseURL: z.string().default(BASE_URL) })
export interface Options { baseURL: string }

export function apply(ctx: Context, config: Options): void {
  const baseURL = endpoint(config.baseURL)
  const siteId = createHash('sha256').update(baseURL).digest('hex').slice(0, 24)
  const credential = credentialKey('dsh-guga-plugin', 'site-' + siteId)
  let registration: AdapterRegistrationHandle | undefined
  let disposed = false
  const forwardsModels = API_REMOTE_FORWARDED_EVENTS.some(({ event }) => event === 'llm/models-updated')
  const catalog = new Catalog(baseURL, fetch, undefined, () => {
    if (disposed || !registration) return
    // 0.2.0/0.2.1 only reload their shared directory on adapter changes.
    // Replacing our own routes publishes one atomic llm/adapters-updated.
    if (forwardsModels) ctx.emit('llm/models-updated', PROVIDER)
    else registration.replace([PROVIDER])
  })
  let updates: Updates | undefined
  ctx.inject(['profileContext', 'pluginManager'], scope => {
    const profile = scope.get('profileContext') as { dir: string }
    const manager = scope.get('pluginManager') as Manager
    if (!profile?.dir || typeof manager?.installBundle !== 'function') return
    const service = new Updates(profile.dir, version, manager)
    updates = service
    const stop = service.start()
    scope.effect(() => () => { stop(); if (updates === service) updates = undefined })
  })

  const account = new Account({
    baseURL, fetcher: fetch,
    async readKey() {
      const current = await ctx.credentials.readRecord(credential)
      return current?.kind === 'grant' ? str(object(current.payload).token) || undefined : undefined
    },
    async saveKey(token) {
      await ctx.credentials.modifyRecord(credential, async () => ({ kind: 'grant', payload: { token } }))
    },
    deleteKey: () => ctx.credentials.deleteRecord(credential),
    onChange: sync,
    open: openInSystemBrowser,
  })
  const adapter = new GugaAdapter({
    key: () => account.key(), routes: key => catalog.routes(key),
    refreshRoutes: key => catalog.refresh(key),
    cachedRoutes: key => catalog.cachedRoutes(key), endpoint: () => baseURL,
    disabled: () => [], meta: () => ({}), antiDegrade: () => false,
    attachments: () => ctx.get('attachments'), fetcher: fetch,
  })

  // DSH 0.3 removed the conditional registration option.
  const toolScopes = new Set<(active: boolean) => void>()
  function bindTools(scope: Context, mount: (track: (dispose: () => void) => void) => void) {
    scope.effect(() => {
      const handles: (() => void)[] = []
      function update(active: boolean) {
        if (!active) {
          for (const dispose of handles.splice(0).reverse()) dispose()
        } else if (!handles.length) {
          try { mount(dispose => handles.push(dispose)) }
          catch (error) { update(false); throw error }
        }
      }
      update(!!registration)
      toolScopes.add(update)
      return () => { toolScopes.delete(update); update(false) }
    })
  }

  function sync(connected: boolean) {
    if (disposed) return
    if (connected) {
      if (registration) registration.replace([PROVIDER])
      else registration = ctx.llm.registerAdapter([PROVIDER], adapter)
    } else {
      catalog.clear()
      registration?.()
      registration = undefined
    }
    for (const update of toolScopes) update(connected)
  }

  async function status(): Promise<Status> {
    const key = await account.key()
    const result: Status = {
      update: updates ? await updates.snapshot() : { current: version, enabled: false, supported: false },
      baseURL, directEndpoint: DIRECT_ENDPOINT, directLink: false,
      customEndpoint: { enabled: false, url: '' }, antiDegrade: false,
      connected: !!key, device: account.pending, authError: account.authError,
    }
    if (!key) return result
    try {
      const [wallet, currency] = await Promise.all([readWallet(fetch, baseURL, key), catalog.currency()])
      result.wallet = walletOf(wallet, currency)
    } catch (error) {
      const denied = error instanceof GatewayError && (error.status === 401 || error.status === 403)
      if (denied) catalog.invalidate(key)
      result.accountError = denied
        ? '咕嘎令牌已失效，请断开后重新连接。' : '暂时无法读取咕嘎账户。'
      result.wallet = account.username ? { username: account.username, packages: [], subscriptions: [] } : undefined
    }
    return result
  }

  void account.key().then(key => {
    // A slow startup read must not overwrite a more recent connection change.
    if (registration === undefined && key) return account.key().then(current => { if (current === key) sync(true) })
  }).catch(() => { if (!disposed) ctx.logger?.warn('Could not read the Guga credential') })

  // 0.2 authenticates inside connection. Only 0.3 provides connection.authentication
  // and its webServer passes the admitted peer directly to each protected handler.
  ctx.inject(['webServer', 'connection'], scope => registerRoutes(scope, account, status, () => updates, async () => {
    const key = await account.key()
    if (!key || !registration) throw new GatewayError(401, '请先连接咕嘎账户。')
    await catalog.refresh(key)
  }))
  ctx.inject(['tools'], scope => bindTools(scope, track =>
    registerCatalogTool(scope, async () => catalog.routes(await account.key()), track)))
  ctx.inject(['tools', 'attachments'], scope => bindTools(scope, track =>
    registerImageTool(scope, baseURL, () => account.key(), key => catalog.routes(key), track)))
  ctx.effect(() => () => {
    disposed = true
    catalog.clear()
    account.cancel()
    registration?.()
  })
}
