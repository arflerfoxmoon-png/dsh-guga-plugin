import { promisify } from 'node:util'
import { brotliCompress, constants } from 'node:zlib'
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import { attributionHeaders, LlmAdapter, LlmError, type GenerateOptions, type LlmResolvedModelInfo, type ReasoningEffortId, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { DISPLAY_NAME, modelFamily, splitRoute, type ModelMeta, type Wire } from '../protocol.ts'
import type { Fetch } from './gateway.ts'
import { modelCaps, windowLabel } from './model-caps.ts'
import { supportsEffort } from './model-reasoning.ts'
import { groupHeaders, type PricingRoute } from './pricing.ts'
import { prepare, serialize } from './wire-request.ts'
import { parseStream, RoutingGroupError } from './wire-stream.ts'

const compress = promisify(brotliCompress)
export const GUGA_FILE_GUIDANCE = 'Tokens prefixed with @ are paths the user explicitly referenced. Relative paths resolve from the workspace root; absolute paths identify files or directories on the host. A trailing slash marks a directory: list it when its contents matter. Anything else is a file: use the read tool when its contents are needed, and do not claim to have inspected it before reading. @"..." quotes a path containing spaces.'
const guidanceZh = '以 @ 开头的词元表示用户明确引用的路径。相对路径以工作区根目录为准，绝对路径指向宿主的文件或目录。末尾有斜杠的是目录，需要其内容时先列出目录。其余均为文件，需要时使用 read 工具读取，读取前不要声称已查看。含空格的路径用 @"..." 引用。'
const insideJson = (text: string) => JSON.stringify(text).slice(1, -1)
export function applyGeminiGuard(json: string, model: string, enabled: boolean) {
  return enabled && /^gemini-4(?:\b|_)/.test(modelFamily(model))
    ? json.replaceAll(insideJson(GUGA_FILE_GUIDANCE), insideJson(guidanceZh)) : json
}

export async function postRelay(fetcher: Fetch, url: string, headers: Record<string, string>, json: string, signal?: AbortSignal) {
  const send = (body: BodyInit, encoding?: string) => fetcher(url, {
    method: 'POST', headers: encoding ? { ...headers, 'content-encoding': encoding } : headers,
    body, signal, redirect: 'error',
  })
  if (Buffer.byteLength(json, 'utf8') >= 16 * 1024) {
    const packed = await compress(Buffer.from(json), { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).catch(() => undefined)
    if (packed && packed.length < Buffer.byteLength(json, 'utf8')) {
      const response = await send(new Uint8Array(packed), 'br')
      if (![400, 415].includes(response.status)) return response
      await response.body?.cancel().catch(() => {})
    }
  }
  return send(json)
}

export function wirePath(wire: Wire, model: string) {
  if (wire === 'gemini') return '/v1beta/models/' + encodeURIComponent(model.replace(/^models\//, '')) + ':streamGenerateContent?alt=sse'
  return { chat: '/v1/chat/completions', responses: '/v1/responses', anthropic: '/v1/messages' }[wire]
}

interface Dependencies {
  key(): Promise<string | undefined>
  routes(key?: string): Promise<PricingRoute[]>
  refreshRoutes?(key: string): Promise<PricingRoute[]>
  cachedRoutes(key?: string): PricingRoute[]
  cachedCaps?(key: string, id: string): Promise<ModelMeta | undefined>
  legacyCatalog?: boolean
  endpoint(): string
  disabled(): readonly string[]
  meta(model: string): { config?: ModelMeta; ui?: ModelMeta }
  antiDegrade(): boolean
  attachments(): Pick<AttachmentStore, 'readImageRequest' | 'readImage'> | undefined
  fetcher: Fetch
}

export class GugaAdapter extends LlmAdapter {
  constructor(private readonly deps: Dependencies) { super() }

  override providerInfo(provider: string) { return { id: provider, name: DISPLAY_NAME } }

  private modelInfo(provider: string, id: string, route?: PricingRoute, cached?: ModelMeta): LlmResolvedModelInfo {
    const { model, group } = splitRoute(id)
    const overrides = this.deps.meta(model)
    const caps = modelCaps(model, route?.tags ?? [], route?.meta, overrides.config, overrides.ui, cached, route?.wire)
    const { contextWindow, input, reasoning, maxTokens } = caps
    const label = windowLabel(caps)
    const text = route && route.badge !== '—' ? route.badge + ' · ' + label : label
    // 0.2.0/0.2.1 only pass the name and description to the web selector.
    const description = this.deps.legacyCatalog && text
      ? [DISPLAY_NAME + ' · ' + text, route?.description].filter(Boolean).join('\n') : route?.description
    const efforts = reasoning?.map(id => ({ id: brandString<ReasoningEffortId>(id), name: id === 'none' ? '关闭' : id })) ?? []
    const defaultEffort = efforts.find(effort => effort.id === caps.defaultReasoning)
    return {
      provider, id, name: group ? `${model} │ ${group}` : model,
      description, inputModalities: input,
      badge: text ? { text, tone: 'neutral' } : undefined,
      context: { contextWindow },
      defaultMaxTokens: maxTokens && maxTokens > 0 && maxTokens < contextWindow ? maxTokens : undefined,
      reasoning: defaultEffort ? { efforts, defaultEffort: defaultEffort.id } : undefined,
    }
  }

  override async listModels(provider: string) {
    const disabled = new Set(this.deps.disabled())
    return this.deps.cachedRoutes(await this.deps.key()).filter(route => !route.video && !route.imageWire && !disabled.has(route.model))
      .map(route => this.modelInfo(provider, route.id, route))
  }

  override async resolveModel(provider: string, model: string) {
    const key = await this.deps.key()
    const route = this.deps.cachedRoutes(key).find(route => route.id === model)
    const cached = !route && key ? await this.deps.cachedCaps?.(key, model) : undefined
    return this.modelInfo(provider, model, route, cached)
  }

  override async *stream(options: GenerateOptions): AsyncGenerator<StreamChunk> {
    const key = await this.deps.key()
    if (!key) throw new LlmError('请先连接咕嘎账户', 'MISSING_CREDENTIAL')
    const { group } = splitRoute(options.model)
    const routes = await this.deps.routes(key)
    const route = routes.find(route => route.id === options.model)
    if (!route || route.video || route.imageWire || (group && !route.groupRef)) {
      throw new LlmError('该模型或分组已不可用，请重新选择。', 'UNKNOWN_MODEL')
    }
    // The first generation may have refreshed a previously empty local catalog.
    // Validate the exact live route before loading attachments or sending data.
    const info = this.modelInfo(options.provider, options.model, route)
    if (options.reasoningEffort && !info.reasoning?.efforts.some(item => item.id === options.reasoningEffort)) {
      throw new LlmError('该模型或分组不支持当前推理力度，请在模型选择器中重新选择。', 'UNSUPPORTED_REASONING_EFFORT')
    }
    if (options.messages.some(message => message.content.some(block => block.type === 'image' && !block.offloaded))
      && info.inputModalities?.includes('image') === false) {
      throw new LlmError('当前模型或分组仅支持文字输入，请选择支持识图的模型。', 'UNSUPPORTED_CONTENT')
    }
    const wire = route.wire
    const reference = route.groupRef
    const native = await prepare(options, wire, this.deps.attachments())
    const json = applyGeminiGuard(JSON.stringify(serialize(wire, native)), native.model, this.deps.antiDegrade())
    const headers = {
      ...attributionHeaders(), ...groupHeaders(reference),
      authorization: 'Bearer ' + key, 'content-type': 'application/json', accept: 'text/event-stream',
      ...(wire === 'anthropic' && { 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
      ...(wire === 'gemini' && { 'x-goog-api-key': key }),
      ...(native.affinity && { 'X-Session-Id': native.affinity }),
    }
    try {
      const response = await postRelay(this.deps.fetcher, this.deps.endpoint() + wirePath(wire, native.model), headers, json, options.signal)
      if (route.chatFallback && [404, 405, 501].includes(response.status) && !options.signal?.aborted) {
        await response.body?.cancel().catch(() => {})
        if (options.reasoningEffort && !supportsEffort(native.model, 'chat', options.reasoningEffort)) {
          throw new LlmError('此线路的 Responses 接口不可用，无法使用 max，请切换分组或选择 xhigh。', 'UNSUPPORTED_REASONING_EFFORT')
        }
        const chat = await prepare(options, 'chat', this.deps.attachments())
        const fallback = await postRelay(this.deps.fetcher, this.deps.endpoint() + wirePath('chat', chat.model),
          headers, JSON.stringify(serialize('chat', chat)), options.signal)
        yield* parseStream(fallback, 'chat', chat.model, options.signal)
        return
      }
      yield* parseStream(response, wire, native.model, options.signal)
    } catch (error) {
      // Refresh metadata only. Never replay a generation on another billing group.
      if (error instanceof RoutingGroupError && !options.signal?.aborted) {
        await this.deps.refreshRoutes?.(key).catch(() => undefined)
      }
      if (error instanceof LlmError || options.signal?.aborted) throw error
      throw new LlmError('咕嘎推理连接中断', 'TRANSPORT')
    }
  }
}
