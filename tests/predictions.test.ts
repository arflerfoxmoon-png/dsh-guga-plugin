import { describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Predictions, lastExchange, suggestion, type Agent } from '../src/host/predictions.ts'
import { submissionsSettled } from '../src/client/prediction.tsx'
import type { GenerateOptions } from '@deepseek-ai/dsh-llm'

const selected = { provider: 'mock', model: 'current/chat' }
const sample = '图片编辑的情况呢？'
function conversation() {
  const source = { kind: 'model', ...selected }
  const events = [
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'user/message', data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '最近表现如何？' }, { type: 'file', data: 'file contents' }] } },
    { type: 'tool/result', data: { content: 'tool result' } },
    { type: 'assistant/message', data: { turn: 1, message: { role: 'assistant', source,
      content: [{ type: 'reasoning', text: 'private reasoning' }, { type: 'text', text: '最近生成图片用时 20 秒。' }] } } },
    { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
  ].map(event => ({ ...event, time: Date.now() }))
  const agent: Agent = { status: 'idle', model: { current: () => selected },
    session: { id: 'example', header: {}, get seq() { return events.length }, eventAt: i => events[i] } }
  return { events, agent }
}

async function fixture(block = false) {
  const dir = await mkdtemp(join(tmpdir(), 'guga-text-'))
  const { agent, events } = conversation()
  const stream = vi.fn(async function* (options: GenerateOptions) {
    if (block) await new Promise<void>(resolve => options.signal!.addEventListener('abort', () => resolve(), { once: true }))
    yield { type: 'reasoning-delta', text: 'private' }
    yield { type: 'text-delta', text: sample }
    yield { type: 'finish', reason: { kind: 'stop' } }
  })
  const prepareCall = vi.fn(async (config: unknown) => ({ config, stream }))
  const llm = { prepareCall } as never
  const make = () => new Predictions(dir, llm, id => id === 'example' ? agent : undefined)
  return { dir, service: make(), make, prepareCall, stream, events, agent }
}

const input = { ...selected, sessionId: 'example' }
const signal = new AbortController().signal

describe('AI follow-ups', () => {
  it('waits for the legacy submission list or the 0.4.1 inbox to settle, including during an upgrade', () => {
    expect(submissionsSettled({ pendingSubmissions: [] })).toBe(true)
    expect(submissionsSettled({ pendingSubmissions: [{}] })).toBe(false)
    expect(submissionsSettled({ inbox: { hasUnsettled: false } })).toBe(true)
    expect(submissionsSettled({ inbox: { hasUnsettled: true }, pendingSubmissions: [] })).toBe(false)
    expect(submissionsSettled({})).toBe(false)
  })

  it('stays off by default, stores only the switch and makes one model request per turn across tabs', async () => {
    const { dir, service, make, stream, prepareCall } = await fixture()
    expect(await service.predict(input, signal)).toBe('')
    expect(prepareCall).not.toHaveBeenCalled()
    await service.enable(true)
    expect(await readFile(join(dir, '.guga-prediction'), 'utf8')).toBe('on')
    expect(await make().isEnabled()).toBe(true)
    const results = await Promise.all([service.predict({ ...input, draft: 'unsent' }, signal), service.predict(input, signal)])
    expect(results.sort()).toEqual(['', sample])
    expect(prepareCall).toHaveBeenCalledOnce()
    expect(stream).toHaveBeenCalledOnce()
    const call = stream.mock.calls[0]![0]
    expect(call).toMatchObject({ ...input, purpose: 'guga-prediction', maxTokens: 256 })
    expect(call.tools).toBeUndefined()
    expect(call.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: JSON.stringify({ user: '最近表现如何？', assistant: '最近生成图片用时 20 秒。' }) }] }])
    await service.enable(false)
    expect(await make().isEnabled()).toBe(false)
  })

  it('skips stale, interrupted and subagent turns, session spoofs, untrusted routes and sensitive text', async () => {
    const { agent, events, service, prepareCall } = await fixture()
    await service.enable(true)
    expect(await service.predict({ ...input, sessionId: 'wrong' }, signal)).toBe('')
    expect(await service.predict({ ...input, provider: 'other' }, signal)).toBe('')
    expect(await service.predict({ ...input, model: 'other' }, signal)).toBe('')
    expect(await service.predict(input, AbortSignal.abort())).toBe('')
    agent.status = 'running'
    expect(await service.predict(input, signal)).toBe('')
    agent.status = 'idle'
    agent.session.header.origin = 'subagent'
    expect(await service.predict(input, signal)).toBe('')
    delete agent.session.header.origin
    const last = events.at(-1)!
    last.time -= 200_000
    expect(lastExchange(agent, selected)).toBeUndefined()
    last.time = Date.now()
    last.data.reason!.kind = 'aborted'
    expect(lastExchange(agent, selected)).toBeUndefined()
    last.data.reason!.kind = 'completed'
    const content = events[1]!.data.content!
    if (typeof content !== 'string') content[0] = { type: 'text', text: 'api_key: dummy' }
    expect(await service.predict(input, signal)).toBe('')
    expect(prepareCall).not.toHaveBeenCalled()
  })

  it.each(['stop', 'disconnect', 'dispose'])('cancels active work on %s', async reason => {
    const { service, stream } = await fixture(true)
    const controller = new AbortController()
    await service.enable(true)
    const request = service.predict(input, controller.signal)
    await vi.waitFor(() => expect(stream).toHaveBeenCalledOnce())
    if (reason === 'stop') await service.enable(false)
    if (reason === 'disconnect') controller.abort()
    if (reason === 'dispose') service.dispose()
    expect(await request).toBe('')
    expect(stream.mock.calls[0]![0].signal?.aborted).toBe(true)
  })

  it('does not turn instructions, multiple lines, authorization or secrets into editable suggestions', () => {
    for (const bad of ['NONE', '/send', 'A\nB', '确认付款', 'https://example.com', 'api_key: fake', 'a'.repeat(97)]) expect(suggestion(bad)).toBe('')
    expect(suggestion('“' + sample + '”')).toBe(sample)
  })
})
