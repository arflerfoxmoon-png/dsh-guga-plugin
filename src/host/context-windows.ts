import { createHmac, randomUUID } from 'node:crypto'
import { open, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { positiveInteger } from './model-caps.ts'
import type { Input, ModelMeta } from '../protocol.ts'
import type { PricingRoute } from './pricing.ts'

const lifetime = 7 * 24 * 3600_000
const maxEntries = 4096
type Entry = { window?: [number, number]; inputs?: [Input[], number] }

function fresh(time: number) {
  const age = Date.now() - time
  return Number.isSafeInteger(time) && age >= 0 && age < lifetime
}

// Only persist confirmed limits and input types. The keyed digest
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
      if ((await file.stat()).size > 640 * 1024) return
      const data: unknown = JSON.parse(await file.readFile('utf8'))
      if (!Array.isArray(data) || data.length > maxEntries) return
      for (const row of data) {
        // 0.3.19 only stored the first three fields.
        if (!Array.isArray(row) || (row.length !== 3 && row.length !== 5)) continue
        const [digest, value, time, inputs, inputTime] = row
        if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) continue
        const entry: Entry = {}
        if (typeof value === 'number' && positiveInteger(value) && fresh(time)) entry.window = [value, time]
        if (Array.isArray(inputs) && inputs.length > 0 && inputs.length <= 2 && fresh(inputTime)
          && inputs.every(x => x === 'text' || x === 'image')) entry.inputs = [inputs, inputTime]
        if (entry.window || entry.inputs) entries.set(digest, entry)
      }
    } finally { await file.close() }
  }

  get(key: string, route: string): ModelMeta | undefined {
    const entry = this.entries.get(this.id(key, route))
    const contextWindow = entry?.window && fresh(entry.window[1]) ? entry.window[0] : undefined
    const input = entry?.inputs && fresh(entry.inputs[1]) ? [...entry.inputs[0]] : undefined
    if (contextWindow || input) return { contextWindow, input }
  }

  get settled() { return this.writing }

  // Called only for an accepted response, never for a failed or detached fetch.
  // Reusing a value must not renew its lifetime or resurrect a removed route.
  replace(key: string, routes: PricingRoute[]) {
    const entries = new Map<string, Entry>()
    for (const { id, meta, imageWire, video } of routes) {
      if (entries.size >= maxEntries) break
      if (imageWire || video) continue
      const digest = this.id(key, id)
      const previous = this.entries.get(digest)
      const entry: Entry = {}
      if (meta.contextWindow && (meta.contextSource === 'catalog' || meta.contextSource === 'input')) {
        entry.window = [meta.contextWindow, Date.now()]
      } else if (meta.contextSource === 'cached' && previous?.window && fresh(previous.window[1])) {
        entry.window = previous.window
      }
      if (meta.input?.length && (meta.inputSource === 'catalog' || meta.inputSource === 'tag')) {
        entry.inputs = [[...meta.input], Date.now()]
      } else if (meta.inputSource === 'cached' && previous?.inputs && fresh(previous.inputs[1])) {
        entry.inputs = previous.inputs
      }
      if (entry.window || entry.inputs) entries.set(digest, entry)
    }
    this.entries = entries
    this.writing = this.writing.then(async () => {
      if (entries !== this.entries) return
      const temp = this.file + '.' + randomUUID()
      const data = JSON.stringify(Array.from(entries, ([digest, entry]) =>
        [digest, ...entry.window ?? [null, null], ...entry.inputs ?? []]))
      try {
        await writeFile(temp, data, { flag: 'wx', mode: 0o600 })
        await rename(temp, this.file)
      } catch { await unlink(temp).catch(() => {}) }
    }).catch(() => {}) // Local storage must never block model selection or a call.
    return this.writing
  }
}
