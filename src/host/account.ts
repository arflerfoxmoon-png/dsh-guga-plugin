import { spawn } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import type { DeviceCode } from '../protocol.ts'
import { endpoint, GatewayError, isWebURL, numeric, object, payload, requestJSON, str, type Fetch } from './gateway.ts'

interface Device extends DeviceCode {
  code: string
  intervalMs: number
  controller: AbortController
}

interface AccountOptions {
  baseURL: string
  fetcher: Fetch
  readKey(): Promise<string | undefined>
  saveKey(key: string): Promise<void>
  deleteKey(): Promise<void>
  onChange(connected: boolean): void
  open(url: string): Promise<void>
  wait?: typeof wait
}

export async function readWallet(fetcher: Fetch, baseURL: string, key: string, signal?: AbortSignal) {
  try {
    return payload(await requestJSON(fetcher, baseURL, '/api/dsh/v1/wallet', { key, signal }))
  } catch (error) {
    if (!(error instanceof GatewayError) || error.status !== 404) throw error
    return payload(await requestJSON(fetcher, baseURL, '/api/usage/token/', { key, signal }))
  }
}

export function affiliateURL(input: string, baseURL: string, affiliate?: string) {
  const url = new URL(input, baseURL)
  if (!isWebURL(url) || url.username || url.password || url.origin !== new URL(baseURL).origin || url.pathname !== '/dsh/device') {
    throw new GatewayError(502, '设备授权链接不属于咕嘎站点')
  }
  if (affiliate && /^[A-Za-z0-9_-]{1,64}$/.test(affiliate)) url.searchParams.set('aff', affiliate)
  return url.href
}

export function openInSystemBrowser(address: string): Promise<void> {
  const url = new URL(address)
  if (!isWebURL(url) || url.username || url.password) throw new GatewayError(400, '浏览器链接无效')
  const [command, args] = process.platform === 'win32' ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url.href]] as const
    : process.platform === 'darwin' ? ['open', [url.href]] as const : ['xdg-open', [url.href]] as const
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], { detached: true, stdio: 'ignore', windowsHide: true })
    child.once('error', () => reject(new GatewayError(502, '无法打开系统浏览器，请复制链接')))
    child.once('spawn', () => { child.unref(); resolve() })
  })
}

export class Account {
  private device?: Device
  private generation = 0
  private writes = Promise.resolve()
  private credentialBlocked = false
  authError?: string
  username?: string

  constructor(private readonly options: AccountOptions) {}

  async key() {
    return this.credentialBlocked ? undefined : this.options.readKey()
  }

  get pending(): DeviceCode | undefined {
    const device = this.device
    return device && { userCode: device.userCode, url: device.url, expiresAt: device.expiresAt }
  }

  cancel() {
    this.generation++
    this.device?.controller.abort()
    this.device = undefined
    this.authError = undefined
  }

  async start(affiliate?: string) {
    this.cancel()
    const generation = this.generation
    const { baseURL, fetcher } = this.options
    let data
    try {
      data = payload(await requestJSON(fetcher, baseURL, '/api/dsh/device/authorize', {
        body: { client_name: 'DSH 咕嘎插件' },
      }))
    } catch (error) {
      if (error instanceof GatewayError && error.status === 404) {
        throw new GatewayError(404, '这个站点尚未启用 DSH 设备授权。')
      }
      throw error
    }
    const code = str(data.device_code)
    const userCode = str(data.user_code)
    const verify = str(data.verification_uri)
    const expiry = numeric(data.expires_in)
    if (!/^[A-Za-z0-9_-]{43}$/.test(code) || !/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/.test(userCode) || !verify || !expiry || expiry <= 0 || expiry > 900) {
      throw new GatewayError(502, '无法读取设备授权码')
    }
    const device: Device = {
      code, userCode, url: affiliateURL(str(data.verification_uri_complete) || verify, baseURL, affiliate),
      expiresAt: Date.now() + expiry * 1000, intervalMs: Math.max(1, numeric(data.interval) ?? 5) * 1000,
      controller: new AbortController(),
    }
    if (generation !== this.generation) throw new GatewayError(409, '设备授权已取消')
    this.device = device
    void this.poll(device, generation)
    return this.pending!
  }

  async reopen() {
    if (!this.device) throw new GatewayError(409, '请先获取设备确认码')
    await this.options.open(this.device.url)
  }

  async console() {
    await this.options.open(endpoint(this.options.baseURL) + '/console/topup')
  }

  async manual(raw: string) {
    const key = raw.trim()
    if (!/^sk-[!-~]{1,1024}$/.test(key)) throw new GatewayError(400, '请输入有效的 sk- API Key')
    this.cancel()
    const generation = this.generation
    const { baseURL, fetcher } = this.options
    const wallet = await readWallet(fetcher, baseURL, key)
    const accepted = await this.accept(key, generation, str(object(wallet.user).username ?? wallet.username))
    if (!accepted) throw new GatewayError(409, '密钥连接已取消')
  }

  async logout() {
    this.cancel()
    await this.queue(async () => {
      const key = await this.key()
      if (key) {
        const { baseURL, fetcher } = this.options
        await requestJSON(fetcher, baseURL, '/api/dsh/device/revoke', { key, body: {} }).catch(error => {
          if (!(error instanceof GatewayError) || error.status !== 401) throw error
        })
      }
      await this.options.deleteKey()
      this.credentialBlocked = true
      this.username = undefined
      this.options.onChange(false)
    })
  }

  private queue<T>(operation: () => Promise<T>) {
    const next = this.writes.then(operation)
    this.writes = next.then(() => {}, () => {})
    return next
  }

  private async accept(key: string, generation: number, username: string) {
    return this.queue(async () => {
      if (generation !== this.generation) return false
      await this.options.saveKey(key)
      this.credentialBlocked = false
      this.username = username || undefined
      this.options.onChange(true)
      return true
    })
  }

  private async poll(device: Device, generation: number) {
    const { baseURL, fetcher } = this.options
    const signal = device.controller.signal
    const sleep = this.options.wait ?? wait
    try {
      let nextDelay = device.intervalMs
      while (!signal.aborted) {
        const remaining = device.expiresAt - Date.now()
        if (remaining <= 0) throw new GatewayError(410, '设备确认码已过期')
        await sleep(Math.min(nextDelay, remaining), undefined, { signal })
        if (Date.now() >= device.expiresAt) throw new GatewayError(410, '设备确认码已过期')
        nextDelay = device.intervalMs
        let json
        try {
          json = await requestJSON(fetcher, baseURL, '/api/dsh/device/token', {
            body: { device_code: device.code }, signal, allowError: true,
          })
        } catch (error) {
          if (!(error instanceof GatewayError) || error.status !== 429) throw error
          nextDelay = Math.max(device.intervalMs, error.retryAfterMs ?? 10_000)
          if (nextDelay >= device.expiresAt - Date.now()) {
            throw new GatewayError(429, '设备授权限流将在确认码过期后解除，请稍后重新连接')
          }
          continue
        }
        const data = payload(json)
        const error = str(data.code ?? object(data.error).code ?? data.error ?? data.message ?? json.message)
        if (error === 'authorization_pending') continue
        if (error === 'slow_down') { device.intervalMs += 2000; nextDelay = device.intervalMs; continue }
        if (error === 'access_denied') throw new GatewayError(403, '设备授权已拒绝')
        if (error === 'expired_token') throw new GatewayError(410, '设备确认码已过期')
        const key = str(data.access_token)
        if (!(json.success === true || data.success === true) || !/^sk-[A-Za-z0-9_-]{16,128}$/.test(key)) {
          throw new GatewayError(502, '设备授权未返回可用的密钥')
        }
        await this.accept(key, generation, str(object(data.user).username ?? object(data.user).name))
        return
      }
    } catch (error) {
      if (this.device === device && !signal.aborted) {
        this.authError = error instanceof GatewayError ? error.message : '设备授权失败，请重试'
      }
    } finally {
      if (this.device === device) this.device = undefined
    }
  }
}
