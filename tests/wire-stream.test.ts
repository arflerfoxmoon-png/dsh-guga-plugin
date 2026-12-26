import { expect, it, vi } from 'vitest'
import { LlmError, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { GugaAdapter } from '../src/host/adapter.ts'
import { defaultCurrency, parsePricing } from '../src/host/pricing.ts'
import { parseStream } from '../src/host/wire-stream.ts'

const model = 'gpt-6.3-astra'
const requestId = '2026010101010100000000000000000TestAbCd'
const headers = { 'x-oneapi-request-id': requestId, 'content-type': 'text/event-stream' }
const sse = (...rows: (object | string)[]) => new Response(rows.map(row =>
  typeof row === 'string' ? row : 'data: ' + JSON.stringify(row) + '\n\n').join(''), { headers })
const usage = { input_tokens: 1234, output_tokens: 8, input_tokens_details: { cached_tokens: 234 } }
const partial = { type: 'response.output_text.delta', delta: 'partial' }
const failed = { type: 'response.failed', response: { status: 'failed', usage,
  error: { code: 'server_error', message: 'private request contents sk-not-for-display' } } }

async function read(stream: AsyncIterable<StreamChunk>) {
  const chunks: StreamChunk[] = []
  try {
    for await (const chunk of stream) chunks.push(chunk)
  } catch (error) {
    if (!(error instanceof LlmError)) throw error
    return { chunks, failure: error.failure }
  }
  return { chunks, failure: undefined }
}

it('keeps reported usage and a safe request id on failed HTTP 200 streams without replaying paid work', async () => {
  const routes = parsePricing({ data: [{ model_name: model, enable_groups: ['demo'], supported_endpoint_types: ['openai'] }],
    group_refs: { demo: '#1' } }, defaultCurrency)
  const fetcher = vi.fn<typeof fetch>(async () => sse(failed))
  const adapter = new GugaAdapter({
    key: async () => 'test', routes: async () => routes, cachedRoutes: () => routes, endpoint: () => 'https://example.test',
    disabled: () => [], meta: () => ({}), antiDegrade: () => false, attachments: () => undefined, fetcher,
  })
  const { chunks, failure } = await read(adapter.stream({ provider: 'guga', model: routes[0].id, messages: [] }))
  expect(fetcher).toHaveBeenCalledOnce()
  expect(failure).toMatchObject({ code: 'INVALID_RESPONSE', requestId })
  expect(failure?.message).toContain('server_error')
  expect(failure?.message).toContain(requestId)
  expect(failure?.message).toContain('使用日志')
  expect(JSON.stringify(failure)).not.toMatch(/private|sk-not-for-display/)
  expect(chunks).toEqual([{ type: 'usage', usage: { inputTokens: 1000, cacheReadTokens: 234, outputTokens: 8, totalTokens: 1242 } }])
})

it.each([
  { type: 'response.done', response: { status: 'failed', error: { code: 'server_error' } } },
  { type: 'response.completed', response: { status: 'failed' } },
  { type: 'response.error', code: 'server_error' },
  { type: 'response.cancelled' },
  { type: 'response.canceled' },
  { type: 'response.incomplete', response: { incomplete_details: { reason: 'unknown' } } },
  { type: 'error', error: { code: 503, message: 'private' } },
  'event: error\ndata: {"type":"server_error","message":"private"}\n\n',
])('never finalizes or automatically retries a partial response after %j', async event => {
  const { chunks, failure } = await read(parseStream(sse(partial, event, 'data: [DONE]\n\n'), 'responses', model))
  expect(failure).toMatchObject({ code: 'INVALID_RESPONSE', requestId })
  expect(failure?.message).not.toContain('private')
  expect(chunks.some(c => c.type === 'finish' || c.type === 'block-end')).toBe(false)
})

it.each([
  ['server_error', 'SERVER'], ['rate_limit_exceeded', 'RATE_LIMIT'],
  ['context_length_exceeded', 'CONTEXT_WINDOW_EXCEEDED'], ['content_policy_violation', 'CONTENT_REFUSED'],
  ['invalid_request_error', 'INVALID_REQUEST'], ['insufficient_quota', 'QUOTA'],
])('classifies %s before any work and does not invent usage', async (code, expected) => {
  const { chunks, failure } = await read(parseStream(sse({ type: 'response.failed', response: {
    error: { code, message: 'private' }, usage: null,
  } }), 'responses', model))
  expect(failure).toMatchObject({ code: expected, requestId })
  expect(failure?.message).toContain(code)
  expect(failure?.message).not.toContain('private')
  expect(chunks).toEqual([])
})

it('keeps untrusted ids, unknown codes and free-form error details out of diagnostics', async () => {
  const response = sse({ type: 'response.failed', response: {
    error: { code: 'not_for_display', message: 'sk-secret', type: 'sensitive-tenant-name' },
  } })
  response.headers.set('x-oneapi-request-id', 'sk-secret')
  const { failure } = await read(parseStream(response, 'responses', model))
  expect(failure?.code).toBe('INVALID_RESPONSE')
  expect(failure?.requestId).toBeUndefined()
  expect(JSON.stringify(failure)).not.toMatch(/secret|sensitive|not_for_display/)
})

it.each(['', 'data: [DONE]\n\n'])('refuses to run pending tools on unconfirmed EOF or DONE (%j)', async ending => {
  const { chunks, failure } = await read(parseStream(sse({ type: 'response.output_item.added',
    item: { type: 'function_call', call_id: 'call1', name: 'demo', arguments: '{"x":' } }, ending), 'responses', model))
  expect(failure).toMatchObject({ code: 'STREAM_CLOSED', requestId })
  expect(chunks.some(c => c.type === 'finish' || c.type === 'block-end')).toBe(false)
})

it('does not retry a broken transport after output, and does not expose transport errors', async () => {
  let sent = false
  const stream = new ReadableStream({
    pull(controller) {
      if (sent) return controller.error(new Error('private'))
      controller.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(partial) + '\n\n'))
      sent = true
    },
  })
  const { failure } = await read(parseStream(new Response(stream, { headers }), 'responses', model))
  expect(failure).toMatchObject({ code: 'STREAM_CLOSED', requestId })
  expect(failure?.message).not.toContain('private')
})

it.each(['response.completed', 'response.done'])('accepts a successful %s and preserves usage once', async type => {
  const { chunks, failure } = await read(parseStream(sse(partial, { type, response: { status: 'completed', usage } }), 'responses', model))
  expect(failure).toBeUndefined()
  expect(chunks.filter(c => c.type === 'usage')).toHaveLength(1)
  expect(chunks.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'stop' } })
})

it('handles max_output_tokens as truncation and content_filter as refusal', async () => {
  const terminal = (reason: string) => ({ type: 'response.incomplete', response: { incomplete_details: { reason } } })
  const limited = await read(parseStream(sse(partial, terminal('max_output_tokens')), 'responses', model))
  expect(limited.chunks.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'max-tokens' } })
  const blocked = await read(parseStream(sse(terminal('content_filter')), 'responses', model))
  expect(blocked.failure).toMatchObject({ code: 'CONTENT_REFUSED', requestId })
})

const tool = { type: 'function_call', call_id: 'call1', name: 'demo', arguments: '' }

it('fills in a missing argument suffix from done without duplicating repeated snapshots', async () => {
  const args = '{"x":1}'
  const { chunks, failure } = await read(parseStream(sse(
    { type: 'response.output_item.added', item: tool },
    { type: 'response.function_call_arguments.delta', delta: '{"x":' },
    { type: 'response.function_call_arguments.done', arguments: args },
    { type: 'response.output_item.done', item: { ...tool, arguments: args } },
    { type: 'response.completed', response: { status: 'completed', output: [{ ...tool, arguments: args }] } },
  ), 'responses', model))
  expect(failure).toBeUndefined()
  expect(chunks.flatMap(c => c.type === 'tool-call-delta' ? [c.argumentsDelta] : []).join('')).toBe(args)
  expect(chunks.filter(c => c.type === 'block-end')).toEqual([{
    type: 'block-end', index: 0, block: { type: 'tool-call', name: 'demo', id: 'call1', arguments: args },
  }])
  expect(chunks.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'tool-calls' } })
})

it.each(['', '{"x":', 'null', '[]'])('rejects invalid tool input %j before finalizing any calls', async args => {
  const response = sse({ type: 'response.completed', response: { status: 'completed',
    output: [{ ...tool, arguments: '{}' }, { ...tool, call_id: 'call2', arguments: args }] } })
  const { chunks, failure } = await read(parseStream(response, 'responses', model))
  expect(failure).toMatchObject({ code: 'MALFORMED_RESPONSE', requestId })
  expect(chunks.some(c => c.type === 'block-end' || c.type === 'finish')).toBe(false)
})

it('preserves an explicit retry delay before generation but not after output', async () => {
  for (const generated of [false, true]) {
    const response = sse(...(generated ? [partial] : []), { type: 'error', code: 'rate_limit_exceeded' })
    response.headers.set('retry-after', '3')
    const { failure } = await read(parseStream(response, 'responses', model))
    expect(failure?.providerRetryAfterMs).toBe(generated ? undefined : 3000)
    expect(failure?.code).toBe(generated ? 'INVALID_RESPONSE' : 'RATE_LIMIT')
  }
})

it('respects client cancellation instead of reporting a provider failure', async () => {
  const controller = new AbortController()
  const abort = new Error('cancelled locally')
  controller.abort(abort)
  await expect(read(parseStream(sse(failed), 'responses', model, controller.signal))).rejects.toBe(abort)
})
