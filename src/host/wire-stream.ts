import { randomUUID } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import { LlmError, type BuiltinLlmFailureCode, type StreamChunk, type TokenUsage, type ToolCallId } from '@deepseek-ai/dsh-llm'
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

export function failure(status?: number, detail = '', retry?: string | null) {
  const hint = detail.toLowerCase()
  if ((status === 403 && /cannot use the requested routing group|no usable automatic routing groups|package key cannot override its routing group/.test(hint))
    || (status === 400 && hint.includes('invalid x-guga-group header'))) {
    return new RoutingGroupError(status)
  }
  if (status === 403 && !/quota|insufficient.balance|billing|authentication|unauthenticated|invalid.api.key/.test(hint)) {
    return new LlmError('请求被拒绝，请检查账号权限及模型访问范围。', 'INVALID_REQUEST', { status })
  }
  const code: BuiltinLlmFailureCode =
    /context.length|context.window|prompt is too long/.test(hint) ? 'CONTEXT_WINDOW_EXCEEDED'
      : /quota|insufficient.balance|billing/.test(hint) || status === 402 ? 'QUOTA'
      : status === 401 || status === 403 || /authentication|unauthenticated|permission.denied/.test(hint) ? 'AUTH'
      : status === 429 || /rate.limit|resource.exhausted/.test(hint) ? 'RATE_LIMIT'
      : status === 408 || status === 504 || /timeout|deadline.exceeded/.test(hint) ? 'TIMEOUT'
      : status === 404 || /model.not.found/.test(hint) ? 'UNKNOWN_MODEL'
      : (status !== undefined && status >= 500) || /overload|server.error|internal|unavailable/.test(hint) ? 'SERVER'
      : status !== undefined && status >= 400 ? 'INVALID_REQUEST' : 'INVALID_RESPONSE'
  const delay = retry ? (numeric(retry) !== undefined ? Number(retry) * 1000 : Date.parse(retry) - Date.now()) : 0
  return new LlmError(status ? `咕嘎推理请求失败（HTTP ${status}）` : '咕嘎推理流返回错误', code, {
    status, ...(delay > 0 && { providerRetryAfterMs: delay }),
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
        yield* state.delta(tool, 'tool-call', state.blocks.get(tool)?.text ? '' : str(item.arguments),
          str(item.call_id) || str(item.id), str(item.name))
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
    case 'response.completed':
    case 'response.incomplete': {
      const response = object(row.response)
      for (const [output_index, raw] of array(response.output).entries()) {
        yield* responsesEvent(state, { output_index, item: raw }, 'response.output_item.done')
      }
      if (response.usage) state.usage = usageOf(object(response.usage), 'responses')
      state.finish = type.endsWith('.incomplete') ? str(object(response.incomplete_details).reason) || 'incomplete' : 'stop'
      break
    }
    case 'response.failed': {
      const error = object(object(row.response).error)
      throw failure(undefined, str(error.code) + ' ' + str(error.message))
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

export async function* parseStream(response: Response, wire: Wire, model: string, signal?: AbortSignal): AsyncGenerator<StreamChunk> {
  await checkResponse(response)
  const state = new Assembly()
  for await (const event of events(response, signal)) {
    if (event.data.trim() === '[DONE]') { state.finish ??= 'stop'; break }
    let row: Json
    try { row = object(JSON.parse(event.data)) } catch { throw new LlmError('咕嘎返回了无效的流事件', 'MALFORMED_RESPONSE') }
    const type = str(row.type) || event.event
    if (type === 'error' || row.error) {
      const error = object(row.error ?? row)
      throw failure(numeric(error.code), [error.status, error.type, error.code, error.message].map(str).join(' '))
    }
    if (wire === 'chat') yield* chatEvent(state, row)
    else if (wire === 'responses') yield* responsesEvent(state, row, type)
    else if (wire === 'anthropic') yield* anthropicEvent(state, row, type)
    else yield* geminiEvent(state, row)
  }
  signal?.throwIfAborted()
  if (!state.finish) throw new LlmError('咕嘎推理流提前关闭', 'STREAM_CLOSED')
  const finish = state.finish.toLowerCase()
  if (/content_filter|content_filtered|refusal|safety|recitation|prohibited/.test(finish)) {
    throw new LlmError('咕嘎模型拒绝了请求内容', 'CONTENT_REFUSED')
  }
  const blocks = [...state.blocks.values()]
  if (!blocks.length && !/length|max.?tokens/.test(finish)) throw new LlmError('咕嘎模型没有返回内容', 'EMPTY_RESPONSE')
  for (const { index, kind, text, id, name } of blocks) {
    if (kind === 'tool-call' && (!id || !name)) throw new LlmError('咕嘎模型返回了不完整的工具调用', 'MALFORMED_RESPONSE')
    yield { type: 'block-end', index, block: kind === 'tool-call'
      ? { type: kind, id: brandString<ToolCallId>(id), name, arguments: text || '{}' } : { type: kind, text } }
  }
  if (state.usage) yield { type: 'usage', usage: state.usage }
  yield {
    type: 'finish',
    reason: { kind: /length|max.?tokens/.test(finish) ? 'max-tokens' : blocks.some(block => block.kind === 'tool-call') ? 'tool-calls' : 'stop' },
    replayState: { response: { wire, model }, blocks: blocks.map(block => block.native) },
  }
}
