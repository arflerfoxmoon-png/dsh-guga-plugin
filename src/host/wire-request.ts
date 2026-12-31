import { imageLimits } from './image-limits.ts'
import { createHash } from 'node:crypto'
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import { LlmError, type ContentBlock, type GenerateOptions } from '@deepseek-ai/dsh-llm'
import { modelFamily, splitRoute, type Wire } from '../protocol.ts'
import { array, object, str } from './gateway.ts'
import { inputModelId } from './model-inputs.ts'

type Json = Record<string, unknown>
type Image = { data: string; mediaType: string }
type Item = { block: ContentBlock; image?: Image; native: Json }
type Turn = { role: 'user' | 'assistant' | 'tool'; items: Item[]; callId?: string; isError?: boolean }
type Options = { request: GenerateOptions; turns: Turn[]; system?: string; affinity?: string; model: string }

export const sessionKey = (sessionId?: string) => sessionId
  ? createHash('sha256').update(sessionId).digest('hex').slice(0, 48) : undefined
const textOf = (items: Item[]) => items.map(({ block }) => block.type === 'text' ? block.text : '').filter(Boolean).join('\n')
const urlOf = (image: Image) => `data:${image.mediaType};base64,${image.data}`

function jsonObject(value: string): Json {
  try { return object(JSON.parse(value)) } catch { return {} }
}

export async function prepare(request: GenerateOptions, wire: Wire, attachments?: Pick<AttachmentStore, 'readImageRequest' | 'readImage'>): Promise<Options> {
  const model = splitRoute(request.model).model
  const images = new Map<string, Promise<Image>>()
  // Keep the current user turn (including tool results) at its original quality.
  const recent = new Set<string>()
  const history = new Map<string, number>()
  let current = true
  for (let i = request.messages.length - 1; i >= 0; i--) {
    const message = request.messages[i]
    for (const block of message.content) {
      if (block.type !== 'image' || block.offloaded) continue
      const { attachmentId, bytes } = block.attachment
      if (current) recent.add(attachmentId)
      else if (!recent.has(attachmentId)) history.set(attachmentId, bytes)
    }
    if (message.role === 'user') current = false
  }
  const compactHistory = /^gpt-[56]/.test(modelFamily(model)) &&
    [...history.values()].reduce((sum, bytes) => sum + bytes, 0) > 2 * 1024 * 1024
  async function picture(block: Extract<ContentBlock, { type: 'image' }>): Promise<Image> {
    if (!attachments) throw new LlmError('咕嘎缺少图片附件服务', 'UNSUPPORTED_CONTENT')
    const ref = block.attachment
    const compact = compactHistory && history.has(ref.attachmentId)
    const scale = Math.min(1, (compact ? 1280 : 2048) / Math.max(ref.width, ref.height))
    try {
      const limits = imageLimits(compact ? 320 * 1024 : 2 * 1024 * 1024)
      const projected = await attachments.readImageRequest(ref, {
        width: Math.max(1, Math.round(ref.width * scale)), height: Math.max(1, Math.round(ref.height * scale)), ...limits,
      }, request.signal)
      return { data: Buffer.from(projected.data).toString('base64'), mediaType: projected.mediaType }
    } catch (error) {
      if (request.signal?.aborted) throw error
      if (object(error).code !== 'ATTACHMENT_PROJECTION_UNSUPPORTED') {
        throw new LlmError('无法读取请求图片', 'UNSUPPORTED_CONTENT')
      }
      const original = await attachments.readImage(ref, request.signal)
      return { data: Buffer.from(original.data).toString('base64'), mediaType: ref.mediaType }
    }
  }

  const system = [request.system ?? '']
  const turns: Turn[] = []
  for (const message of request.messages) {
    const replay = message.role === 'assistant' && message.source.provider === request.provider
      && splitRoute(message.source.model).model === model ? object(message.source.replayState) : {}
    const info = object(replay.response)
    const metadata = info.wire === wire && info.model === model ? array(replay.blocks) : []
    const items = await Promise.all(message.content.map(async (block, index): Promise<Item> => {
      const native = object(metadata[index])
      if (block.type !== 'image') return { block, native }
      if (block.offloaded) return { block: { type: 'text', text: `[图片附件 ${block.attachment.attachmentId} 已卸载]` }, native }
      const id = block.attachment.attachmentId
      if (!images.has(id)) images.set(id, picture(block))
      return { block, native, image: await images.get(id) }
    }))
    if (message.role === 'system') {
      system.push(textOf(items))
    } else if (message.role === 'tool') {
      turns.push({ role: 'tool', items, callId: message.toolCallId, isError: message.isError })
    } else if (message.role !== 'developer' || textOf(items)) {
      turns.push({ role: message.role === 'developer' ? 'user' : message.role, items })
    }
  }
  return { request, turns, model, system: system.filter(Boolean).join('\n\n') || undefined, affinity: sessionKey(request.sessionId) }
}

function chat({ request, turns, system, model, affinity }: Options): Json {
  const effort = request.reasoningEffort
  const deepseek = inputModelId(model).startsWith('deepseek-')
  const messages: Json[] = system ? [{ role: 'system', content: system }] : []
  for (const turn of turns) {
    const text = textOf(turn.items)
    const images = turn.items.flatMap(item => item.image ? [{ type: 'image_url', image_url: { url: urlOf(item.image) } }] : [])
    const content = images.length ? [...(text ? [{ type: 'text', text }] : []), ...images] : text
    if (turn.role === 'tool') {
      messages.push({ role: 'tool', tool_call_id: turn.callId, content: text || ' ' })
      if (images.length) {
        const last = messages.at(-2)
        if (last?.role === 'user' && Array.isArray(last.content)) {
          last.content.push(...images)
          messages.splice(-2, 1)
          messages.push(last)
        } else {
          messages.push({ role: 'user', content: images })
        }
      }
      continue
    }
    const tools = turn.items.flatMap(({ block }) => block.type === 'tool-call'
      ? [{ type: 'function', id: block.id, function: { name: block.name, arguments: block.arguments } }] : [])
    const reasoning = turn.items.flatMap(({ block }) => block.type === 'reasoning' ? [block.text] : []).join('')
    if (content || tools.length || reasoning) messages.push({
      role: turn.role, content: content || null, ...(tools.length && { tool_calls: tools }),
      ...(turn.role === 'assistant' && reasoning && { reasoning_content: reasoning }),
    })
  }
  // OpenAI requires a contiguous run of tool results before user content.
  for (let i = 1; i < messages.length; i++) {
    if (messages[i].role !== 'tool') continue
    let previous = i - 1
    while (previous >= 0 && messages[previous].role === 'user' && Array.isArray(messages[previous].content)) {
      ;[messages[previous], messages[previous + 1]] = [messages[previous + 1], messages[previous]]
      previous--
    }
  }
  return {
    model, stream: true, stream_options: { include_usage: true }, messages,
    max_tokens: request.maxTokens, temperature: request.temperature, stop: request.stop,
    // DeepSeek's Chat API uses a separate switch. "none" is a Responses value.
    thinking: deepseek && effort ? { type: effort === 'none' ? 'disabled' : 'enabled' } : undefined,
    reasoning_effort: deepseek && effort === 'none' ? undefined : effort, user: affinity,
    tools: request.tools?.length ? request.tools.map(tool => ({
      type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters },
    })) : undefined,
  }
}

function responses({ request, turns, system, model, affinity }: Options): Json {
  const input: Json[] = []
  for (const turn of turns) {
    if (turn.role === 'tool') {
      input.push({ type: 'function_call_output', call_id: turn.callId, output: textOf(turn.items) })
      const images = turn.items.flatMap(item => item.image ? [{ type: 'input_image', image_url: urlOf(item.image), detail: 'auto' }] : [])
      if (images.length) input.push({ role: 'user', content: images })
      continue
    }
    let content: Json[] = []
    const flush = () => {
      if (content.length) input.push({ role: turn.role, content })
      content = []
    }
    for (const { block, image, native } of turn.items) {
      if (block.type === 'text' && block.text) content.push({
        type: turn.role === 'assistant' ? 'output_text' : 'input_text', text: block.text,
        ...(turn.role === 'assistant' && { annotations: [] }),
      })
      if (image && turn.role === 'user') content.push({ type: 'input_image', image_url: urlOf(image), detail: 'auto' })
      if (block.type === 'tool-call') {
        flush()
        input.push({ type: 'function_call', call_id: block.id, name: block.name, arguments: block.arguments })
      }
      if (block.type === 'reasoning' && native.type === 'reasoning' && str(native.encrypted_content) && str(native.id)) {
        flush()
        input.push({ type: 'reasoning', id: native.id, encrypted_content: native.encrypted_content, summary: array(native.summary) })
      }
    }
    flush()
  }
  return {
    model, stream: true, store: false, input, instructions: system, prompt_cache_key: affinity,
    include: ['reasoning.encrypted_content'], max_output_tokens: request.maxTokens,
    temperature: request.reasoningEffort ? undefined : request.temperature,
    reasoning: request.reasoningEffort ? {
      effort: request.reasoningEffort, summary: request.reasoningEffort === 'none' ? undefined : 'auto',
    } : undefined,
    tools: request.tools?.length ? request.tools.map(tool => ({
      type: 'function', name: tool.name, description: tool.description, parameters: tool.parameters, strict: false,
    })) : undefined,
  }
}

function anthropic({ request, turns, system, model, affinity }: Options): Json {
  const messages: { role: 'user' | 'assistant'; content: Json[] }[] = []
  const tools: Json[] = (request.tools ?? []).map(tool => ({ name: tool.name, description: tool.description, input_schema: tool.parameters }))
  const prompt: Json[] = system ? [{ type: 'text', text: system }] : []
  for (const turn of turns) {
    const role = turn.role === 'assistant' ? 'assistant' : 'user'
    let content = turn.items.flatMap(({ block, image, native }): Json[] => {
      if (image) return [{ type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } }]
      if (block.type === 'text' && block.text) return [{ type: 'text', text: block.text }]
      if (block.type === 'tool-call') return [{ type: 'tool_use', id: block.id, name: block.name, input: jsonObject(block.arguments) }]
      if (block.type === 'reasoning' && str(native.signature)) return [{ type: 'thinking', thinking: block.text, signature: native.signature }]
      if (block.type === 'reasoning' && str(native.redacted)) return [{ type: 'redacted_thinking', data: native.redacted }]
      return []
    })
    if (turn.role === 'tool') content = [{
      type: 'tool_result', tool_use_id: turn.callId, content: content.length ? content : [{ type: 'text', text: ' ' }], is_error: turn.isError,
    }]
    if (!content.length) continue
    const last = messages.at(-1)
    if (last?.role === role) {
      if (turn.role === 'tool') {
        const firstPlain = last.content.findIndex(block => block.type !== 'tool_result')
        last.content.splice(firstPlain < 0 ? last.content.length : firstPlain, 0, ...content)
      } else last.content.push(...content)
    } else messages.push({ role, content })
  }
  const tail = messages.slice(-3).reverse().flatMap(turn => turn.content.slice().reverse().filter(part => part.type !== 'thinking' && part.type !== 'redacted_thinking').slice(0, 1))
  for (const part of [tools.at(-1), prompt.at(-1), ...tail].filter((item): item is Json => item !== undefined).slice(0, 4)) {
    part.cache_control = { type: 'ephemeral' }
  }
  const effort = request.reasoningEffort
  return {
    model, stream: true, messages, max_tokens: request.maxTokens ?? 8192,
    system: prompt.length ? prompt : undefined, tools: tools.length ? tools : undefined,
    metadata: affinity ? { user_id: affinity } : undefined, stop_sequences: request.stop,
    temperature: effort ? undefined : request.temperature,
    thinking: !effort ? undefined : effort === 'none' ? { type: 'disabled' }
      : inputModelId(model).startsWith('deepseek-') ? { type: 'enabled' } : { type: 'adaptive', display: 'summarized' },
    output_config: effort && effort !== 'none' ? { effort } : undefined,
  }
}

function gemini({ request, turns, system, model }: Options): Json {
  const contents: { role: 'user' | 'model'; parts: Json[] }[] = []
  const names = new Map<string, { name: string; nativeId?: string }>()
  for (const turn of turns) {
    const role = turn.role === 'assistant' ? 'model' : 'user'
    let parts = turn.items.flatMap(({ block, image, native }): Json[] => {
      const signature = str(native.thoughtSignature)
      const signed = signature ? { thoughtSignature: signature } : {}
      if (block.type === 'tool-call') {
        const nativeId = str(native.nativeId) || undefined
        names.set(block.id, { name: block.name, nativeId })
        return [{ functionCall: { name: block.name, args: jsonObject(block.arguments), id: nativeId }, ...signed }]
      }
      if (image) return [{ inlineData: { mimeType: image.mediaType, data: image.data } }]
      if (block.type === 'text' && (block.text || signature)) return [{ text: block.text, ...signed }]
      if (block.type === 'reasoning' && signature) return [{ text: block.text, thought: true, ...signed }]
      return []
    })
    if (turn.role === 'tool') {
      const call = names.get(turn.callId ?? '')
      if (!call) continue
      const images = parts.flatMap(part => part.inlineData ? [{ inlineData: part.inlineData }] : [])
      parts = [{ functionResponse: {
        name: call.name, id: call.nativeId, response: { [turn.isError ? 'error' : 'output']: textOf(turn.items) },
        ...(images.length && { parts: images }),
      } }]
    }
    if (!parts.length) continue
    const last = contents.at(-1)
    if (last?.role === role) last.parts.push(...parts)
    else contents.push({ role, parts })
  }
  const effort = request.reasoningEffort
  const budgets: Record<string, number> = { none: 0, minimal: 128, low: 1024, medium: 4096, high: 8192, max: 16384 }
  const thinking = !effort ? undefined : /^gemini-2\./.test(inputModelId(model))
    ? { includeThoughts: true, thinkingBudget: budgets[effort] ?? 4096 }
    : { includeThoughts: true, thinkingLevel: effort.toUpperCase() }
  return {
    contents, systemInstruction: system ? { parts: [{ text: system }] } : undefined,
    generationConfig: {
      maxOutputTokens: request.maxTokens, temperature: request.temperature, stopSequences: request.stop, thinkingConfig: thinking,
    },
    tools: request.tools?.length ? [{ functionDeclarations: request.tools.map(tool => ({
      name: tool.name, description: tool.description, parametersJsonSchema: tool.parameters,
    })) }] : undefined,
  }
}

export const serialize = (wire: Wire, options: Options) => ({ chat, responses, anthropic, gemini })[wire](options)
