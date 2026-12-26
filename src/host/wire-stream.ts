import { randomUUID } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import { LlmError, type BuiltinLlmFailureCode, type ProviderRequestId, type StreamChunk, type TokenUsage, type ToolCallId } from '@deepseek-ai/dsh-llm'
import type { Wire } from '../protocol.ts'
import { array, numeric, object, str } from './gateway.ts'

type Json = Record<string, unknown>
type Event = { event: string; data: string }
type Kind = 'text' | 'reasoning' | 'tool-call'
type Block = {
  index: number; kind: Kind; text: string; id: string; name: string; native: Json
}

export async function* events(response: Response, signal?: AbortSignal): AsyncGenerator<Event> {
  if (!response.body) throw new LlmError('咕嘎返回了空的流', 'EMPTY_RESPONSE')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let event = ''
  let lines: string[] = []
  try {
    let done = false
    while (!done) {
      signal?.throwIfAborted()
      const chunk = await reader.read()
      done = chunk.done
      buffer += done ? decoder.decode() + '\n\n' : decoder.decode(chunk.value, { stream: true })
      for (;;) {
        const newline = buffer.search(/[\r\n]/)
        if (newline === -1 || (!done && buffer[newline] === '\r' && newline === buffer.length - 1)) break
        const line = buffer.slice(0, newline)
        buffer = buffer.slice(newline + (buffer.slice(newline, newline + 2) === '\r\n' ? 2 : 1))
        if (!line) {
          if (lines.length) yield { event, data: lines.join('\n') }
          event = ''
          lines = []
          continue
        }
        const colon = line.indexOf(':')
        const key = colon < 0 ? line : line.slice(0, colon)
        const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '')
        if (key === 'event') event = value
        if (key === 'data') lines.push(value)
      }
      if (buffer.length + lines.reduce((sum, item) => sum + item.length, 0) > 32 * 1024 * 1024) {
        throw new LlmError('咕嘎流事件过大', 'MALFORMED_RESPONSE')
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export class RoutingGroupError extends LlmError {
  constructor(status: number) {
    super('所选分组不可用或无权访问，请刷新模型目录并重新选择分组。', 'UNKNOWN_MODEL', { status })
  }
}

// Only known machine codes can go into a session. Upstream messages, arbitrary
// identifiers and request content must never be copied into a failure.
const streamCodes: Record<string, [BuiltinLlmFailureCode, string]> = {
  server_error: ['SERVER', '上游服务出错'],
  internal_server_error: ['SERVER', '上游服务出错'],
  server_is_overloaded: ['SERVER', '上游服务繁忙'],
  service_unavailable_error: ['SERVER', '上游服务暂不可用'],
  overloaded_error: ['SERVER', '上游服务繁忙'],
  rate_limit_exceeded: ['RATE_LIMIT', '上游请求限流'],
  rate_limit_error: ['RATE_LIMIT', '上游请求限流'],
  insufficient_quota: ['QUOTA', '上游额度不足'],
  usage_limit_reached: ['QUOTA', '上游已达用量限制'],
  timeout: ['TIMEOUT', '上游响应超时'],
  request_timeout: ['TIMEOUT', '上游响应超时'],
  context_length_exceeded: ['CONTEXT_WINDOW_EXCEEDED', '上下文过长，请压缩会话'],
  content_policy_violation: ['CONTENT_REFUSED', '模型拒绝了请求内容'],
  content_filter: ['CONTENT_REFUSED', '模型拒绝了请求内容'],
  invalid_prompt: ['INVALID_REQUEST', '上游拒绝了提示词'],
  invalid_request_error: ['INVALID_REQUEST', '上游不接受当前请求'],
  invalid_tool_arguments: ['INVALID_RESPONSE', '上游返回的工具参数无效'],
  model_not_found: ['UNKNOWN_MODEL', '上游模型不可用'],
}

function streamFailure(row: Json, data: Json, retry: string | null) {
  const raw = data.error ?? row.error
  const error = object(raw)
  const tags = [error.code, row.code, error.type, row.type].map(value => str(value).toLowerCase())
  const tag = tags.find(value => Object.hasOwn(streamCodes, value))
  const status = [error.status, error.code, row.status, row.code].map(numeric)
    .find((n): n is number => n !== undefined && Number.isInteger(n) && n >= 400 && n <= 599)
  const hint = [...tags, str(error.status), str(error.message), str(row.message), str(raw)].join(' ')
  return classifiedFailure(status, hint, retry, tag)
}

export function failure(status?: number, detail = '', retry?: string | null) {
  return classifiedFailure(status, detail, retry)
}

function classifiedFailure(status: number | undefined, detail: string, retry?: string | null, tag?: string) {
  const hint = detail.toLowerCase()
  if ((status === 403 && /cannot use the requested routing group|no usable automatic routing groups|package key cannot override its routing group/.test(hint))
    || (status === 400 && hint.includes('invalid x-guga-group header'))) {
    return new RoutingGroupError(status)
  }
  if (status === 403 && !/quota|insufficient.balance|billing|authentication|unauthenticated|invalid.api.key/.test(hint)) {
    return new LlmError('请求被拒绝，请检查账号权限及模型访问范围。', 'INVALID_REQUEST', { status })
  }
  const code: BuiltinLlmFailureCode = tag ? streamCodes[tag][0]
      : /context.length|context.window|prompt is too long/.test(hint) ? 'CONTEXT_WINDOW_EXCEEDED'
      : /quota|insufficient.balance|billing/.test(hint) || status === 402 ? 'QUOTA'
      : status === 401 || status === 403 || /authentication|unauthenticated|permission.denied/.test(hint) ? 'AUTH'
      : status === 429 || /rate.limit|resource.exhausted/.test(hint) ? 'RATE_LIMIT'
      : status === 408 || status === 504 || /timeout|deadline.exceeded/.test(hint) ? 'TIMEOUT'
      : status === 404 || /model.not.found/.test(hint) ? 'UNKNOWN_MODEL'
      : (status !== undefined && status >= 500) || /overload|server.error|internal|unavailable/.test(hint) ? 'SERVER'
      : status !== undefined && status >= 400 ? 'INVALID_REQUEST' : 'INVALID_RESPONSE'
  const delay = retry ? (numeric(retry) !== undefined ? Number(retry) * 1000 : Date.parse(retry) - Date.now()) : 0
  const message = tag ? streamCodes[tag][1] + '（' + tag + '）'
    : status ? '咕嘎推理请求失败（HTTP ' + status + '）' : '上游生成失败，未返回可识别的错误码'
  return new LlmError(message, code, {
    status, ...(Number.isFinite(delay) && delay > 0 && { providerRetryAfterMs: delay }),
  })
}

export async function checkResponse(response: Response) {
  if (response.ok) return
  const data = await response.json().catch(() => ({}))
  const error = object(object(data).error)
  throw failure(response.status, [error.code, error.type, error.message].map(str).join(' '), response.headers.get('retry-after'))
}

class Assembly {
  readonly blocks = new Map<string, Block>()
  usage?: TokenUsage
  finish?: string
  hasTerminalOutput = false

  get progressed() {
    return this.blocks.size > 0 || this.hasTerminalOutput || !!(this.usage?.totalTokens || this.usage?.inputTokens
      || this.usage?.outputTokens || this.usage?.cacheReadTokens || this.usage?.reasoningTokens)
  }

  start(key: string, kind: Kind, id = '', name = '') {
    const existing = this.blocks.get(key)
    if (existing) return { block: existing }
    const block = { index: this.blocks.size, kind, text: '', id, name, native: {} }
    this.blocks.set(key, block)
    const chunk: StreamChunk = { type: 'block-start', index: block.index, blockType: kind }
    return { block, chunk }
  }
  *delta(key: string, kind: Kind, text: string, id?: string, name?: string): Generator<StreamChunk> {
    const { block, chunk } = this.start(key, kind, id, name)
    if (chunk) yield chunk
    if (id) block.id = id
    if (name) block.name = name
    if (!text) return
    block.text += text
    if (kind === 'tool-call') yield {
      type: 'tool-call-delta', index: block.index, id: brandString<ToolCallId>(block.id),
      ...(block.name && { name: block.name }), argumentsDelta: text,
    }
    else yield { type: kind === 'text' ? 'text-delta' : 'reasoning-delta', index: block.index, text }
  }

  // A done event may contain a missing final delta or the full arguments.
  *toolSnapshot(key: string, text: string, id: string, name: string): Generator<StreamChunk> {
    const previous = this.blocks.get(key)
    const prefix = previous?.text ?? ''
    if (text && previous && !text.startsWith(prefix)) previous.text = text
    yield* this.delta(key, 'tool-call', text.startsWith(prefix) ? text.slice(prefix.length) : '', id, name)
  }
}

function usageOf(data: Json, wire: Wire, previous?: TokenUsage): TokenUsage {
  const count = (value: unknown) => numeric(value)
  if (wire === 'anthropic') {
    const inputTokens = count(data.input_tokens) ?? previous?.inputTokens ?? 0
    const outputTokens = count(data.output_tokens) ?? previous?.outputTokens ?? 0
    const cacheReadTokens = count(data.cache_read_input_tokens) ?? previous?.cacheReadTokens
    const cacheWriteTokens = count(data.cache_creation_input_tokens) ?? previous?.cacheWriteTokens
    return {
      inputTokens, outputTokens,
      ...(cacheReadTokens !== undefined && { cacheReadTokens }),
      ...(cacheWriteTokens !== undefined && { cacheWriteTokens }),
      totalTokens: inputTokens + outputTokens + (cacheReadTokens ?? 0) + (cacheWriteTokens ?? 0),
    }
  }
  const details = object(data.prompt_tokens_details ?? data.input_tokens_details)
  const outputDetails = object(data.completion_tokens_details ?? data.output_tokens_details)
  const prompt = count(data.prompt_tokens ?? data.input_tokens ?? data.promptTokenCount) ?? 0
  const cached = count(details.cached_tokens ?? data.prompt_cache_hit_tokens ?? data.cachedContentTokenCount)
  const reasoning = count(outputDetails.reasoning_tokens ?? data.thoughtsTokenCount)
  const output = count(data.completion_tokens ?? data.output_tokens ?? data.candidatesTokenCount) ?? 0
  const outputTokens = output + (wire === 'gemini' ? reasoning ?? 0 : 0)
  return {
    inputTokens: Math.max(0, prompt - (cached ?? 0)), outputTokens,
    ...(cached !== undefined && { cacheReadTokens: cached }),
    ...(reasoning !== undefined && { reasoningTokens: reasoning }),
    totalTokens: count(data.total_tokens ?? data.totalTokenCount) ?? prompt + outputTokens,
  }
}

function* chatEvent(state: Assembly, row: Json): Generator<StreamChunk> {
  if (row.usage) state.usage = usageOf(object(row.usage), 'chat')
  const choice = object(array(row.choices)[0])
  const delta = object(choice.delta ?? choice.message)
  if (str(delta.content)) yield* state.delta('text', 'text', str(delta.content))
  if (str(delta.reasoning_content ?? delta.reasoning)) yield* state.delta('reasoning', 'reasoning', str(delta.reasoning_content ?? delta.reasoning))
  for (const [index, raw] of array(delta.tool_calls).entries()) {
    const call = object(raw)
    const fn = object(call.function)
    const key = 'tool:' + (numeric(call.index) ?? index)
    const id = str(call.id) || state.blocks.get(key)?.id || `call_${randomUUID()}`
    yield* state.delta(key, 'tool-call', str(fn.arguments), id, str(fn.name))
  }
  if (str(choice.finish_reason)) state.finish = str(choice.finish_reason)
}

function* responsesEvent(state: Assembly, row: Json, type: string): Generator<StreamChunk> {
  const index = numeric(row.output_index) ?? 0
  const item = object(row.item)
  const reasoning = 'reason:' + index
  const tool = 'tool:' + index
  const text = 'text:' + index + ':' + (numeric(row.content_index) ?? 0)
  switch (type) {
    case 'response.output_text.delta':
    case 'response.refusal.delta':
      yield* state.delta(text, 'text', str(row.delta))
      break
    case 'response.reasoning_summary_text.delta':
    case 'response.reasoning_text.delta':
      yield* state.delta(reasoning, 'reasoning', str(row.delta))
      break
    case 'response.output_item.added':
    case 'response.output_item.done':
      if (item.type === 'function_call') {
        yield* state.toolSnapshot(tool, str(item.arguments),
          str(item.call_id) || state.blocks.get(tool)?.id || str(item.id), str(item.name))
      }
      if (item.type === 'reasoning') {
        const summary = array(item.summary).map(part => str(object(part).text)).join('\n')
        yield* state.delta(reasoning, 'reasoning', state.blocks.get(reasoning)?.text ? '' : summary)
        state.blocks.get(reasoning)!.native = item
      }
      if (item.type === 'message' && type.endsWith('.done')) {
        for (const [partIndex, part] of array(item.content).entries()) {
          const key = 'text:' + index + ':' + partIndex
          const value = str(object(part).text ?? object(part).refusal)
          if (value && !state.blocks.has(key)) yield* state.delta(key, 'text', value)
        }
      }
      break
    case 'response.function_call_arguments.delta':
      yield* state.delta(tool, 'tool-call', str(row.delta), state.blocks.get(tool)?.id || str(row.item_id))
      break
    case 'response.function_call_arguments.done':
      yield* state.toolSnapshot(tool, str(row.arguments), state.blocks.get(tool)?.id || str(row.item_id), str(row.name))
      break
    case 'response.done':
    case 'response.completed':
    case 'response.incomplete': {
      const response = object(row.response)
      const incomplete = type === 'response.incomplete' || response.status === 'incomplete'
      const reason = str(object(response.incomplete_details).reason)
      if (incomplete) {
        if (/^(content_filter|content_filtered|content_policy_violation|safety|refusal)$/.test(reason)) {
          throw new LlmError('模型拒绝了请求内容', 'CONTENT_REFUSED')
        }
        if (!/^(max_output_tokens|max_tokens|length)$/.test(reason)) {
          throw new LlmError('上游未完成生成（response.incomplete）', 'INVALID_RESPONSE')
        }
      } else if (response.status && response.status !== 'completed') {
        throw new LlmError('上游未确认生成完成', 'INVALID_RESPONSE')
      }
      for (const [output_index, raw] of array(response.output).entries()) {
        yield* responsesEvent(state, { output_index, item: raw }, 'response.output_item.done')
      }
      state.finish = incomplete ? 'length' : 'stop'
      break
    }
  }
}

function* anthropicEvent(state: Assembly, row: Json, type: string): Generator<StreamChunk> {
  const key = String(row.index ?? 0)
  const data = object(row.content_block)
  const delta = object(row.delta)
  const usage = row.usage ?? object(row.message).usage
  if (usage) state.usage = usageOf(object(usage), 'anthropic', state.usage)
  if (type === 'content_block_start') {
    if (data.type === 'text') yield* state.delta(key, 'text', str(data.text))
    if (data.type === 'tool_use') {
      const input = object(data.input)
      yield* state.delta(key, 'tool-call', Object.keys(input).length ? JSON.stringify(input) : '', str(data.id), str(data.name))
    }
    if (data.type === 'thinking' || data.type === 'redacted_thinking') {
      yield* state.delta(key, 'reasoning', str(data.thinking))
      const native = state.blocks.get(key)!.native
      if (str(data.signature)) native.signature = data.signature
      if (str(data.data)) native.redacted = data.data
    }
  }
  if (type === 'content_block_delta') {
    if (delta.type === 'text_delta') yield* state.delta(key, 'text', str(delta.text))
    if (delta.type === 'thinking_delta') yield* state.delta(key, 'reasoning', str(delta.thinking))
    if (delta.type === 'input_json_delta') yield* state.delta(key, 'tool-call', str(delta.partial_json))
    const block = state.blocks.get(key)
    if (block && delta.type === 'signature_delta') block.native.signature = str(block.native.signature) + str(delta.signature)
  }
  if (type === 'message_delta' && str(delta.stop_reason)) state.finish = str(delta.stop_reason)
  if (type === 'message_stop') state.finish ??= 'stop'
}

function* geminiEvent(state: Assembly, row: Json): Generator<StreamChunk> {
  if (row.usageMetadata) state.usage = usageOf(object(row.usageMetadata), 'gemini')
  if (object(row.promptFeedback).blockReason) throw new LlmError('咕嘎模型拒绝了请求内容', 'CONTENT_REFUSED')
  const candidate = object(array(row.candidates)[0])
  for (const part of array(object(candidate.content).parts).map(object)) {
    const fn = object(part.functionCall)
    const signature = str(part.thoughtSignature)
    const nativeId = str(fn.id)
    const kind = fn.name ? 'tool-call' : part.thought ? 'reasoning' : 'text'
    if (!fn.name && !str(part.text) && !signature) continue
    const last = [...state.blocks.entries()].at(-1)
    const hasCompatibleText = last && last[1].kind === kind && (!signature || !last[1].native.thoughtSignature)
    const key = kind === 'tool-call' || !hasCompatibleText ? 'part:' + state.blocks.size : last[0]
    const id = fn.name ? nativeId || `call_${randomUUID()}` : undefined
    yield* state.delta(key, kind, fn.name ? JSON.stringify(fn.args ?? {}) : str(part.text), id, str(fn.name))
    const native = state.blocks.get(key)!.native
    if (signature) native.thoughtSignature = signature
    if (nativeId) native.nativeId = nativeId
  }
  if (str(candidate.finishReason)) state.finish = str(candidate.finishReason)
}

function validArguments(text: string) {
  try {
    const args: unknown = JSON.parse(text)
    return !!args && typeof args === 'object' && !Array.isArray(args)
  } catch { return false }
}

async function* readStream(state: Assembly, response: Response, wire: Wire, signal?: AbortSignal) {
  for await (const event of events(response, signal)) {
    if (event.data.trim() === '[DONE]') {
      // Responses requires an explicit terminal event before a tool can run.
      if (wire !== 'responses') state.finish ??= 'stop'
      break
    }
    let row: Json
    try { row = object(JSON.parse(event.data)) } catch { throw new LlmError('咕嘎返回了无效的流事件', 'MALFORMED_RESPONSE') }
    const type = /^response\.(failed|error|cancelled|canceled|incomplete)$/.test(event.event)
      ? event.event : str(row.type) || event.event
    if (wire === 'responses') {
      const data = object(row.response)
      const usage = object(data.usage ?? row.usage)
      if (['input_tokens', 'output_tokens', 'total_tokens'].some(key => numeric(usage[key]) !== undefined)) {
        state.usage = usageOf(usage, wire)
      }
      if (array(data.output).length) state.hasTerminalOutput = true
      if (type === 'response.cancelled' || type === 'response.canceled' || data.status === 'cancelled' || data.status === 'canceled') {
        throw new LlmError('上游取消了生成', 'INVALID_RESPONSE')
      }
      if (event.event === 'error' || type === 'error' || row.error || data.error
        || type === 'response.failed' || type === 'response.error' || data.status === 'failed') {
        throw streamFailure(row, data, response.headers.get('retry-after'))
      }
      yield* responsesEvent(state, row, type)
      continue
    }
    if (type === 'error' || event.event === 'error' || row.error) {
      throw streamFailure(row, {}, response.headers.get('retry-after'))
    }
    if (wire === 'chat') yield* chatEvent(state, row)
    else if (wire === 'anthropic') yield* anthropicEvent(state, row, type)
    else yield* geminiEvent(state, row)
  }
  signal?.throwIfAborted()
  if (!state.finish) throw new LlmError('咕嘎推理流提前关闭，未收到完成事件', 'STREAM_CLOSED')
  const finish = state.finish.toLowerCase()
  if (/content_filter|content_filtered|refusal|safety|recitation|prohibited/.test(finish)) {
    throw new LlmError('咕嘎模型拒绝了请求内容', 'CONTENT_REFUSED')
  }
  const blocks = [...state.blocks.values()]
  const limited = /length|max.?tokens/.test(finish)
  if (!blocks.length && !limited) throw new LlmError('咕嘎模型没有返回内容', 'EMPTY_RESPONSE')
  for (const block of blocks) {
    if (block.kind !== 'tool-call') continue
    if (!block.id || !block.name || (wire === 'responses' && !limited && !validArguments(block.text))) {
      throw new LlmError('咕嘎模型返回了不完整的工具调用', 'MALFORMED_RESPONSE')
    }
  }
  return { blocks, limited }
}

export async function* parseStream(response: Response, wire: Wire, model: string, signal?: AbortSignal): AsyncGenerator<StreamChunk> {
  const state = new Assembly()
  let result
  try {
    await checkResponse(response)
    result = yield* readStream(state, response, wire, signal)
  } catch (error) {
    if (signal?.aborted || error instanceof RoutingGroupError) throw error
    const protect = wire === 'responses' && state.progressed
    const failure = error instanceof LlmError ? error.failure
      : { message: '咕嘎推理连接中断', code: protect ? 'STREAM_CLOSED' : 'TRANSPORT' }
    const id = response.headers.get('x-oneapi-request-id') ?? ''
    const requestId = /^(?:\d{14}[A-Za-z0-9]{8,60}|req[-_][A-Za-z0-9_-]{1,80})$/.test(id)
      ? brandString<ProviderRequestId>(id) : undefined
    // DSH retries SERVER, TIMEOUT, RATE_LIMIT, TRANSPORT and EMPTY_RESPONSE by
    // default. Once generation has begun a retry can bill the same turn twice.
    const code = protect && ['SERVER', 'TIMEOUT', 'RATE_LIMIT', 'TRANSPORT', 'EMPTY_RESPONSE'].includes(failure.code)
      ? 'INVALID_RESPONSE' : failure.code as BuiltinLlmFailureCode
    const message = [failure.message, protect && '重试前请核对使用日志', requestId && '请求 ID ' + requestId]
      .filter(Boolean).join('。')
    if (state.usage) yield { type: 'usage', usage: state.usage }
    throw new LlmError(message, code, {
      requestId, status: failure.status, providerRetryAfterMs: protect ? undefined : failure.providerRetryAfterMs,
    })
  }
  const { blocks, limited } = result
  for (const { index, kind, text, id, name } of blocks) {
    yield { type: 'block-end', index, block: kind === 'tool-call'
      ? { type: kind, id: brandString<ToolCallId>(id), name, arguments: text || '{}' } : { type: kind, text } }
  }
  if (state.usage) yield { type: 'usage', usage: state.usage }
  yield {
    type: 'finish',
    reason: { kind: limited ? 'max-tokens' : blocks.some(block => block.kind === 'tool-call') ? 'tool-calls' : 'stop' },
    replayState: { response: { wire, model }, blocks: blocks.map(block => block.native) },
  }
}
