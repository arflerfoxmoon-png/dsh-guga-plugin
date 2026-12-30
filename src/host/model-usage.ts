import { createHash, randomUUID } from 'node:crypto'
import { readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PROVIDER, type ModelUsage } from '../protocol.ts'
import { object } from './gateway.ts'

// Older grants have a token only. Never put either identifier in a filename or response.
export function accountPartition(site: string, token: string, userId: unknown) {
  const key = typeof userId === 'number' && Number.isSafeInteger(userId) && userId > 0 ? 'user:' + userId : 'grant:' + token
  return createHash('sha256').update(site).update('\0').update(key).digest('hex').slice(0, 32)
}

const limit = 200
function valid(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 512
}

type Session = { header: { origin?: string }; isOwnSeq?(seq: number): boolean }
type Event = { type: string; seq: number; data: unknown; sourceEventSeqs?: readonly number[] }

export class ModelHistory {
  private pending = Promise.resolve()
  private readonly cache = new Map<string, Promise<ModelUsage>>()
  private readonly accounts = new WeakMap<Session, string | undefined>()

  constructor(private readonly dir: string) {}

  // Live commits only. Failed attempts, predictions and imported history never
  // count as a choice. Do not attribute an in-flight call to a replacement grant.
  observe(session: Session, event: Event, account?: string) {
    if (event.type === 'step/start') {
      this.accounts.set(session, account)
      return
    }
    if (event.type !== 'assistant/message' || session.header.origin === 'subagent'
      || event.sourceEventSeqs?.length || session.isOwnSeq?.(event.seq) === false) return
    const data = object(event.data)
    const message = object(data.message)
    const { kind, provider, model } = object(message.source)
    if (data.interrupted || message.role !== 'assistant' || kind !== 'model' || !valid(provider) || !valid(model)) return
    if (provider === PROVIDER && (!account || (this.accounts.has(session) && this.accounts.get(session) !== account))) return
    const scope = provider === PROVIDER ? account! : 'native'
    this.pending = this.pending.then(async () => {
      const rows = await this.load(scope)
      // Reduce old weights together, preserving catalog order at equal weight.
      // The aggregate is bounded without retaining a timeline of individual calls.
      if (rows.reduce((n, row) => n + row[2], 0) >= limit) {
        for (let i = rows.length - 1; i >= 0; i--) {
          rows[i][2] = Math.floor(rows[i][2] / 2)
          if (!rows[i][2]) rows.splice(i, 1)
        }
      }
      const entry = rows.find(row => row[0] === provider && row[1] === model)
      if (entry) entry[2]++
      else rows.push([provider, model, 1])
      const file = this.file(scope)
      const tmp = file + '.' + randomUUID()
      try {
        await writeFile(tmp, JSON.stringify(rows), { flag: 'wx', mode: 0o600 })
        await rename(tmp, file)
      } catch {
        await unlink(tmp).catch(() => {})
      }
    }).catch(() => {}) // Ranking must not block a session when storage is unavailable.
  }

  async snapshot(account?: string): Promise<ModelUsage> {
    await this.pending
    const native = await this.load('native')
    const relay = account ? await this.load(account) : []
    return [...native, ...relay].map(([provider, model, count]) => [provider, model, count])
  }

  private file(scope: string) {
    return join(this.dir, 'guga-model-usage-' + scope + '.json')
  }

  private load(scope: string) {
    let pending = this.cache.get(scope)
    if (!pending) {
      pending = readFile(this.file(scope), 'utf8').then(text => {
        const rows: unknown = JSON.parse(text)
        if (!Array.isArray(rows) || rows.length > limit) return []
        return rows.filter((row): row is ModelUsage[number] => Array.isArray(row) && row.length === 3
          && valid(row[0]) && valid(row[1]) && Number.isSafeInteger(row[2]) && row[2] > 0 && row[2] <= limit
          && (row[0] === PROVIDER) === (scope !== 'native'))
      }).catch(() => [])
      this.cache.set(scope, pending)
    }
    return pending
  }
}
