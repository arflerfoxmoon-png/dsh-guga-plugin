import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { UpdateState } from '../protocol.ts'

const repo = 'arflerfoxmoon-png/dsh-guga-plugin'
const name = 'dsh-guga-plugin'
const maxSize = 8 * 1024 * 1024
export interface Manager {
  installBundle(path: string, options: { expected: { name: string; version: string } }): Promise<{ application: string; changed: boolean }>
}

export function newer(version: string, current: string) {
  if (!/^v(?:0|[1-9]\d{0,7})(?:\.(?:0|[1-9]\d{0,7})){2}$/.test(version)) return false
  const parts = current.split('.').map(Number)
  for (const [i, value] of version.slice(1).split('.').map(Number).entries()) {
    if (parts[i] !== value) return value > parts[i]
  }
  return false
}

export class Updates {
  readonly state: UpdateState
  private active?: Promise<void>
  private stopped = false
  private readonly preference: string
  private readonly ready: Promise<void>
  constructor(private dir: string, current: string, private manager: Manager, private fetcher = fetch) {
    this.preference = join(dir, '.guga-auto-update')
    this.state = { current, enabled: false }
    this.ready = readFile(this.preference, 'utf8').then(value => { this.state.enabled = value === 'on' }, () => {})
  }

  async snapshot() { await this.ready; return { ...this.state } }

  start() {
    const tick = async () => {
      await this.ready
      if (this.state.enabled && !this.stopped) await this.run('auto')
    }
    const initial = setTimeout(tick, 30_000)
    const timer = setInterval(tick, 12 * 3600_000)
    initial.unref()
    timer.unref()
    return () => { this.stopped = true; clearTimeout(initial); clearInterval(timer) }
  }

  async enable(value: boolean) {
    await this.ready
    await writeFile(this.preference, value ? 'on' : 'off')
    this.state.enabled = value
    if (value) await this.run('auto')
  }

  async run(mode: 'check' | 'auto' | 'install') {
    await this.ready
    if (this.stopped || this.state.installed) return
    if (this.active) return this.active
    this.active = this.perform(mode).catch(() => {
      this.state.message = '更新失败，请检查 GitHub 连接或 DSH 插件管理器后重试。'
    }).finally(() => { this.active = undefined })
    return this.active
  }

  private async perform(mode: 'check' | 'auto' | 'install') {
    const state = this.state
    state.message = '正在检查正式版…'
    const meta = await this.fetcher('https://api.github.com/repos/' + repo + '/releases/latest', {
      signal: AbortSignal.timeout(15000), redirect: 'error',
    })
    if (!meta.ok) throw Error()
    const release = await meta.json()
    if (release.draft || release.prerelease || typeof release.tag_name !== 'string') throw Error()
    if (!newer(release.tag_name, state.current)) {
      state.available = undefined
      state.message = '已是最新正式版'
      return
    }
    const version = release.tag_name.slice(1)
    const file = name + '-' + version + '.tgz'
    const asset = release.assets.find((a: { name: string }) => a.name === file)
    if (!asset || !/^sha256:[a-f0-9]{64}$/.test(asset.digest) || !Number.isSafeInteger(asset.size) ||
        asset.size < 1 || asset.size > maxSize) throw Error()
    state.available = version
    state.message = '发现新版本 v' + version
    if (mode === 'check') return
    const url = 'https://github.com/' + repo + '/releases/download/v' + version + '/' + file
    const response = await this.fetcher(url, { signal: AbortSignal.timeout(60000) }).catch(() => undefined)
    if (!response?.ok || !response.body) {
      state.message = '安装包下载失败，请检查 GitHub 下载连接，或在 DSH 插件管理器中手动安装。'
      return
    }
    const chunks: Buffer[] = []
    let size = 0
    const reader = response.body.getReader()
    for (;;) {
      const { done, value: chunk } = await reader.read()
      if (done) break
      size += chunk.length
      if (size > asset.size) { await reader.cancel(); throw Error() }
      chunks.push(Buffer.from(chunk))
    }
    const bytes = Buffer.concat(chunks)
    if (size !== asset.size || 'sha256:' + createHash('sha256').update(bytes).digest('hex') !== asset.digest) throw Error()
    const cache = join(this.dir, '.guga-updates', asset.digest.slice(7))
    await mkdir(cache, { recursive: true })
    const path = join(cache, file)
    try { await writeFile(path, bytes, { flag: 'wx' }) }
    catch { if (!(await readFile(path)).equals(bytes)) throw Error() }
    if (this.stopped || (mode === 'auto' && !state.enabled)) return
    state.message = '正在安装 v' + version
    const result = await this.manager.installBundle(path, { expected: { name, version } })
    if (!result.changed || !['applied', 'restart-required'].includes(result.application)) throw Error()
    state.installed = version
    state.available = undefined
    if (result.application === 'applied') {
      state.current = version
      state.message = '更新已生效，刷新页面即可载入新版界面。'
    } else {
      state.message = '已安装 v' + version + '，重启 DSH 后生效'
    }
  }
}
