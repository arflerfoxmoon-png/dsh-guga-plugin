import { createHmac, randomUUID } from 'node:crypto'
import { open, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { positiveInteger } from './model-caps.ts'
import type { PricingRoute } from './pricing.ts'

const lifetime = 7 * 24 * 3600_000
const maxEntries = 4096
type Entry = [window: number, confirmedAt: number]

function fresh(time: number) {
  const age = Date.now() - time
  return Number.isSafeInteger(time) && age >= 0 && age < lifetime
}

// Only persist the most recent catalog's numeric capacities. The keyed digest
// binds an exact group/model to its site and grant without storing any of them.
export class ContextWindows {
  private readonly file: string
  private entries = new Map<string, Entry>()
  readonly ready: Promise<void>
  private writing: Promise<void>

  constructor(dir: string, private readonly site: string) {
    this.file = join(dir, '.guga-context-' + site + '.json')
    this.ready = this.writing = this.restore().catch(() => {})
  }

  private id(key: string, route: string) {
    return createHmac('sha256', key).update(this.site).update('\0').update(route).digest('hex')
  }

  private async restore() {
    const entries = this.entries
    const file = await open(this.file, 'r')
    try {
      if ((await file.stat()).size > 512 * 1024) return
      const data: unknown = JSON.parse(await file.readFile('utf8'))
      if (!Array.isArray(data) || data.length > maxEntries) return
      for (const row of data) {
        if (!Array.isArray(row) || row.length !== 3) continue
        const [digest, value, time] = row
        if (typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest) && typeof value === 'number'
          && positiveInteger(value) && fresh(time)) entries.set(digest, [value, time])
      }
    } finally { await file.close() }
  }

  get(key: string, route: string) {
    const entry = this.entries.get(this.id(key, route))
    return entry && fresh(entry[1]) ? entry[0] : undefined
  }

  get settled() { return this.writing }

  // Called only for an accepted response, never for a failed or detached fetch.
  // Reusing a value must not renew its lifetime or resurrect a removed route.
  replace(key: string, routes: PricingRoute[]) {
    const entries = new Map<string, Entry>()
    for (const { id, meta, imageWire, video } of routes) {
      if (entries.size >= maxEntries) break
      if (imageWire || video || !meta.contextWindow) continue
      const digest = this.id(key, id)
      if (meta.contextSource === 'catalog' || meta.contextSource === 'input') {
        entries.set(digest, [meta.contextWindow, Date.now()])
      } else if (meta.contextSource === 'cached') {
        const previous = this.entries.get(digest)
        if (previous && fresh(previous[1])) entries.set(digest, previous)
      }
    }
    this.entries = entries
    this.writing = this.writing.then(async () => {
      if (entries !== this.entries) return
      const temp = this.file + '.' + randomUUID()
      const data = JSON.stringify(Array.from(entries, ([digest, entry]) => [digest, ...entry]))
      try {
        await writeFile(temp, data, { flag: 'wx', mode: 0o600 })
        await rename(temp, this.file)
      } catch { await unlink(temp).catch(() => {}) }
    }).catch(() => {}) // Local storage must never block model selection or a call.
    return this.writing
  }
}
