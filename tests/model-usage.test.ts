import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { accountPartition, ModelHistory } from '../src/host/model-usage.ts'

let dir: string
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'model-history-')) })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

const session = { header: {}, isOwnSeq: () => true }
const user = accountPartition('site', 'private-grant', 123)
const other = accountPartition('site', 'another-grant', 456)
function response(provider = 'guga', model = '福利::deepseek-v4-pro') {
  return {
    type: 'assistant/message', seq: 2,
    data: { message: { role: 'assistant', source: { kind: 'model', provider, model },
      get content(): never { throw new Error('Message body must not be read') } } },
  }
}

it('isolates sites and users across grant renewals, including grants without an account id', () => {
  expect(accountPartition('site', 'renewed', 123)).toBe(user)
  expect(accountPartition('other-site', 'private-grant', 123)).not.toBe(user)
  expect(accountPartition('site', 'private-grant', 456)).not.toBe(user)
  expect(accountPartition('site', 'legacy', undefined)).not.toBe(accountPartition('site', 'legacy2', undefined))
  expect(accountPartition('site', 'legacy', 0)).toBe(accountPartition('site', 'legacy', undefined))
})

it('serializes concurrent counts, survives restart and never exposes another account', async () => {
  const history = new ModelHistory(dir)
  for (let i = 0; i < 5; i++) history.observe(session, response(), user)
  history.observe(session, response('guga', '其他::qwen3'), other)
  history.observe(session, response('deepseek-account', 'deepseek-v4-pro'), user)
  history.observe(session, response('custom', 'fresh'))
  const native = [['deepseek-account', 'deepseek-v4-pro', 1], ['custom', 'fresh', 1]]
  expect(await history.snapshot()).toEqual(native)
  expect(await history.snapshot(user)).toEqual([...native, ['guga', '福利::deepseek-v4-pro', 5]])
  expect(await new ModelHistory(dir).snapshot(other)).toEqual([...native, ['guga', '其他::qwen3', 1]])
  expect(await new ModelHistory(dir).snapshot(user)).toEqual(await history.snapshot(user))
  const files = await readdir(dir)
  expect(files).toHaveLength(3)
  expect(files.join()).not.toContain('private-grant')
  expect(JSON.parse(await readFile(join(dir, 'guga-model-usage-' + user + '.json'), 'utf8')))
    .toEqual([['guga', '福利::deepseek-v4-pro', 5]])
})

it('ignores failed, interrupted, borrowed, auxiliary and unauthenticated calls', async () => {
  const history = new ModelHistory(dir)
  const event = response()
  history.observe(session, event)
  history.observe(session, { ...event, type: 'assistant/attempt' }, user)
  history.observe(session, { ...event, type: 'user/message' }, user)
  history.observe(session, { ...event, data: { ...event.data, interrupted: true } }, user)
  history.observe(session, { ...event, sourceEventSeqs: [1] }, user)
  history.observe({ header: { origin: 'subagent' } }, event, user)
  history.observe({ header: {}, isOwnSeq: () => false }, event, user)
  history.observe(session, response('', 'model'), user)
  history.observe(session, { ...event, data: { message: { role: 'assistant', source: { kind: 'synthetic' } } } }, user)
  history.observe(session, { ...event, type: 'step/start' }, user)
  history.observe(session, event, other)
  expect(await history.snapshot(other)).toEqual([])
  expect(await history.snapshot(user)).toEqual([])
  expect(await readdir(dir)).toEqual([])
})

it('recovers from corrupt or unwritable storage and ages out stale weights without losing new requests', async () => {
  const file = join(dir, 'guga-model-usage-native.json')
  await writeFile(file, '{broken')
  expect(await new ModelHistory(dir).snapshot()).toEqual([])
  await writeFile(file, JSON.stringify([['deepseek', 'previous', 199], ['openai', 'stale', 1],
    ['guga', 'foreign', 18], [false, 'bogus', 9], ['bogus', 'negative', -1]]))
  const history = new ModelHistory(dir)
  history.observe(session, response('openai', 'new'))
  expect(await history.snapshot()).toEqual([['deepseek', 'previous', 99], ['openai', 'new', 1]])
  const offline = new ModelHistory(join(dir, 'missing'))
  offline.observe(session, response(), user)
  expect(await offline.snapshot(user)).toEqual([['guga', '福利::deepseek-v4-pro', 1]])
})
