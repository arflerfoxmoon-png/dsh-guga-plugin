import { imageLimits } from './image-limits.ts'
import { createHash, randomInt, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type { Context } from '@deepseek-ai/cordis'
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import type { FileAttachmentRef, ImageAttachmentRef, ImageMediaType } from '@deepseek-ai/dsh-attachment/types'
import { attributionHeaders, type Message } from '@deepseek-ai/dsh-llm'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { array, GatewayError, object, str, type Fetch } from './gateway.ts'
import { downloadImage, imageURL, maxImageBytes } from './image-download.ts'
import { imagePromptLimit, imageReferenceLimit, imageSettings, isKrea, novelDimensions, referenceMaxBytes, type ImageOptions } from './image-rules.ts'
import { groupHeaders, type PricingRoute } from './pricing.ts'

const deadline = 8 * 60_000
const maxResponseBytes = Math.ceil(maxImageBytes / 3) * 4 + 2 * 1024 * 1024
const formats = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }

type ReferenceImage = { data: Uint8Array; mediaType: 'image/png' | 'image/jpeg' | 'image/webp' }

function imageRequest(route: PricingRoute, prompt: string, options: ImageOptions, references: readonly ReferenceImage[]) {
  const { model } = route
  const stream = /^gpt-image-2\.[56]-(flare|sunburst)(?:-4k)?$/.test(model)
  const { size, ratio, canvas } = imageSettings(route, options)
  const negative = options.negative_prompt?.trim()
  const encode = (image: ReferenceImage) => Buffer.from(image.data).toString('base64')
  if (route.imageWire === 'gemini-image') {
    const parts = [{ text: prompt }, ...references.map(image =>
      ({ inlineData: { data: encode(image), mimeType: image.mediaType } }))]
    return { path: '/v1beta/models/' + encodeURIComponent(model.replace(/^models\//, '')) + ':generateContent',
      body: { contents: [{ role: 'user', parts }],
        generationConfig: { responseModalities: ['IMAGE'],
          ...(size && { imageConfig: { imageSize: size, aspectRatio: ratio } }) } } }
  }
  if (route.imageWire === 'gemini-chat-image') {
    const canvas = size && ratio ? '\n\nImage canvas: ' + size + ', aspect ratio ' + ratio + '.' : ''
    const text = (references.length ? 'Generate one image using the supplied reference images.' : 'Generate one image.') + '\n\n' + prompt + canvas
    const content = references.length ? [{ type: 'text', text }, ...references.map(image => ({
      type: 'image_url', image_url: { url: 'data:' + image.mediaType + ';base64,' + encode(image) },
    }))] : text
    return { path: '/v1/chat/completions',
      body: { model, stream: false, modalities: ['image', 'text'],
        messages: [{ role: 'user', content }],
        ...(size && { image_config: { image_size: size, aspect_ratio: ratio } }) } }
  }
  if (route.imageWire === 'novelai-image' && !references.length) {
    const drawing = { prompt, ...(negative && { negative_prompt: negative }), size: novelDimensions(size, ratio),
      n_samples: 1, steps: 28, scale: 5, quality: false,
      uc_preset: 'none', seed: randomInt(0x1_0000_0000), sampler: 'k_euler_ancestral', noise_schedule: 'karras', image_format: 'png' }
    return { path: '/v1/chat/completions',
      body: { model, stream: false, messages: [{ role: 'user', content: JSON.stringify(drawing) }] } }
  }
  if (canvas && size) {
    const [width, height] = size.split('x')
    prompt += '\n\nCanvas requirement: exactly ' + width + ' pixels wide by ' + height + ' pixels high; aspect ratio ' + ratio + '.'
  }
  if (references.length) {
    const body = new FormData()
    body.set('model', model)
    body.set('prompt', prompt)
    body.set('n', '1')
    if (stream) body.set('stream', 'true')
    if (route.imageWire === 'novelai-image') {
      body.set('size', novelDimensions(size, ratio).join('x'))
      if (negative) body.set('negative_prompt', negative)
    } else if (size) body.set('size', size)
    body.set('response_format', 'b64_json')
    if (isKrea(model)) {
      body.set('reference_mode', 'source')
      body.set('aspect_ratio', ratio ?? '1:1')
    }
    const field = references.length === 1 ? 'image' : 'image[]'
    for (const [index, image] of references.entries()) {
      body.append(field, new Blob([new Uint8Array(image.data)], { type: image.mediaType }), 'reference-' + (index + 1) + '.' + formats[image.mediaType])
    }
    return { path: '/v1/images/edits', body }
  }
  return { path: '/v1/images/generations',
    body: { model, prompt, n: 1, ...(stream && { stream }), ...(size && { size }), ...(model.startsWith('gpt-image-') && { response_format: 'b64_json' }),
      ...(isKrea(model) && { response_format: 'b64_json', aspect_ratio: ratio ?? '1:1' }) } }
}

async function readResponse(response: Response, limit: number) {
  const reader = response.body?.getReader()
  if (!reader) throw new GatewayError(502, '咕嘎未返回生图结果')
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > limit) throw new GatewayError(502, '生图响应超出大小限制')
      chunks.push(value)
    }
    return Buffer.concat(chunks, bytes)
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

type ImageSource = { base64?: string; url?: string }

function* markdownImages(value: unknown): Generator<ImageSource> {
  const links = str(value).matchAll(/!\[[^\]\r\n]{0,1024}\]\(<?(data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+|https:\/\/[^\s)>]+)>?\)/gi)
  for (const [, url] of links) yield { url }
}

function* imageSources(body: Record<string, unknown>): Generator<ImageSource> {
  for (const entry of array(body.data).map(object)) {
    yield { base64: str(entry.b64_json), url: str(entry.url) }
  }
  for (const candidate of array(body.candidates).map(object)) {
    for (const part of array(object(candidate.content).parts).map(object)) {
      if (part.thought === true) continue
      const inline = object(part.inlineData ?? part.inline_data)
      const file = object(part.fileData ?? part.file_data)
      yield { base64: str(inline.data), url: str(file.fileUri ?? file.file_uri) }
      yield* markdownImages(part.text)
    }
  }
  for (const choice of array(body.choices).map(object)) {
    const message = object(choice.message)
    for (const part of [...array(message.content), ...array(message.images)].map(object)) {
      const image = object(part.image_url)
      yield { url: str(image.url ?? part.image_url ?? part.url) }
      yield* markdownImages(part.text)
    }
    yield* markdownImages(message.content)
  }
}

function mediaType(bytes: Buffer): ImageMediaType | undefined {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg'
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  if (/^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6))) return 'image/gif'
}

type ImageStore = Pick<AttachmentStore, 'saveImage' | 'saveFile'>

async function storeImage(bytes: Buffer, attachments: ImageStore, signal: AbortSignal) {
  signal.throwIfAborted()
  const type = mediaType(bytes)
  if (!type || bytes.length > maxImageBytes) throw new GatewayError(502, '咕嘎返回的图片格式或大小不受支持')
  const name = 'guga-image.' + formats[type]
  const attachment = await attachments.saveImage({ data: bytes, mediaType: type, name }).catch(() => undefined)
  signal.throwIfAborted()
  if (attachment && !attachment.originalDimensions && attachment.bytes === bytes.length && attachment.mediaType === type) {
    return { attachment }
  }
  try {
    const original = await attachments.saveFile({ data: bytes, name: 'original-' + name })
    return { attachment, original, message: attachment ? undefined : 'DSH 无法生成预览，原图已附上。' }
  } catch (error) {
    if (!attachment) throw error
    return { attachment, message: '预览已保存，原图文件未能保存。' }
  }
}

export async function generateImage(
  fetcher: Fetch, baseURL: string, key: string, routes: readonly PricingRoute[],
  attachments: ImageStore, id: string, prompt: string, signal: AbortSignal,
  options: ImageOptions = {}, onResponse?: (requestId: string) => void,
  getImage: typeof downloadImage = downloadImage,
  references: readonly ReferenceImage[] = [],
) {
  const route = routes.find(route => route.id === id && route.imageWire && route.groupRef && route.groupRef !== 'auto')
  if (!route) throw new Error('该生图路由不可用，请用 guga_catalog 查询当前账号的生图模型和分组。')
  if (!prompt.trim() || prompt.length > imagePromptLimit) throw new Error('生图提示词须为 1 至 8000 字符。')
  if (references.length > imageReferenceLimit(route)) throw new Error('该分组不支持这些参考图，请查看 guga_catalog。')
  const { path, body: requestBody } = imageRequest(route, prompt.trim(), options, references)
  const multipart = requestBody instanceof FormData
  const response = await fetcher(baseURL + path, {
    method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(deadline)]),
    headers: {
      ...attributionHeaders(), ...groupHeaders(route.groupRef), authorization: 'Bearer ' + key,
      ...(!multipart && { 'content-type': 'application/json' }), accept: 'application/json, text/event-stream',
      ...(route.imageWire === 'gemini-image' && { 'x-goog-api-key': key }),
      ...((route.imageWire === 'gemini-chat-image' || isKrea(route.model)) && { 'x-guga-image-keepalive': '1' }),
      ...(route.imageWire === 'openai-image' && route.model.startsWith('gpt-image-') && { 'x-guga-image-keepalive': '1', 'x-guga-image-compact': '1' }),
    },
    body: multipart ? requestBody : JSON.stringify(requestBody),
  }).catch(error => {
    if (signal.aborted) throw error
    throw new GatewayError(502, '咕嘎生图响应中断。请先查看站内用量记录，再决定是否重试。')
  })
  const requestId = response.headers.get('x-oneapi-request-id') ?? undefined
  if (requestId) onResponse?.(requestId)
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    throw new GatewayError(response.status, `咕嘎生图失败（HTTP ${response.status}）。请检查该分组的可用性或余额。`)
  }
  const result = { model: route.model, group: route.group, requestId }
  const binary = /^image\//i.test(response.headers.get('content-type') ?? '')
  const body = await readResponse(response, binary ? maxImageBytes : maxResponseBytes)
  if (binary || mediaType(body)) {
    return { ...result, ...await storeImage(body, attachments, signal) }
  }
  let payload: Record<string, unknown>
  try {
    const text = body.toString('utf8')
    if (/^text\/event-stream/i.test(response.headers.get('content-type') ?? '')) {
      payload = {}
      for (const frame of text.split(/\r?\n\r?\n/)) {
        const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n')
        if (!data || data === '[DONE]' || data === 'ping') continue
        const item = object(JSON.parse(data))
        if (item.error || item.type === 'error') throw new Error('Image stream error')
        if (str(item.type).endsWith('.completed') || /^event:\s*[\w.]+\.completed\s*$/m.test(frame)) {
          payload = Array.isArray(item.data) ? item : { data: [item] }
        }
      }
    } else payload = object(JSON.parse(text))
  }
  catch { throw new GatewayError(502, '咕嘎返回了无法读取的生图响应') }
  // A keepalive can precede a terminal JSON error on an already-open HTTP 200.
  if (payload.error) throw new GatewayError(502, '咕嘎生图失败。请先查看站内用量记录，再决定是否重试。')
  let deliveryFailed = false
  const downloadSignal = AbortSignal.any([signal, AbortSignal.timeout(45_000)])
  for (const source of imageSources(payload)) {
    const dataURL = /^data:image\/[a-z]+;base64,([A-Za-z0-9+/=]+)$/i.exec(source.url ?? '')
    const encoded = source.base64 || dataURL?.[1]
    if (encoded) {
      try {
        return { ...result, ...await storeImage(Buffer.from(encoded, 'base64'), attachments, signal) }
      } catch { deliveryFailed = true }
    }
    const url = imageURL(source.url ?? '')
    if (url) {
      try {
        return { ...result, ...await storeImage(await getImage(url, downloadSignal), attachments, signal) }
      } catch { deliveryFailed = true }
    }
    signal.throwIfAborted()
  }
  if (deliveryFailed) throw new GatewayError(502, '咕嘎返回了图片，但下载或保存失败。请先查看站内用量记录。')
  if (str(object(payload.promptFeedback).blockReason) || array(payload.candidates).some(item =>
    ['SAFETY', 'IMAGE_SAFETY', 'PROHIBITED_CONTENT'].includes(str(object(item).finishReason)))) {
    throw new GatewayError(422, '模型未提供图片，请检查提示词是否符合该模型的内容要求。')
  }
  throw new GatewayError(502, '咕嘎未返回可显示的图片。请先查看站内用量记录。')
}

type JobReceipt = {
  jobId: string
  state: 'pending' | 'completed' | 'incomplete'
  model: string
  group: string
  requestId?: string
  usageLogs: string
  attachment?: ImageAttachmentRef
  original?: FileAttachmentRef
  message?: string
}

function messageImages(message?: Message) {
  return message?.content.flatMap(block => block.type === 'image' ? [block.attachment] : []) ?? []
}

function userImages(messages: Message[]) {
  return messages.filter(message => message.role === 'user')
}

async function readReference(attachments: AttachmentStore, ref: ImageAttachmentRef, signal: AbortSignal): Promise<ReferenceImage> {
  const scale = Math.min(1, 2048 / Math.max(ref.width, ref.height))
  const limits = imageLimits(referenceMaxBytes)
  const image = await attachments.readImageRequest(ref, {
    width: Math.max(1, Math.round(ref.width * scale)),
    height: Math.max(1, Math.round(ref.height * scale)),
    ...limits,
  }, signal).catch(() => {
    signal.throwIfAborted()
    throw new Error('无法读取参考图，请重新上传 PNG、JPEG 或 WebP 图片。')
  })
  const { data, mediaType } = image
  if (data.byteLength > referenceMaxBytes || (mediaType !== 'image/png' && mediaType !== 'image/jpeg' && mediaType !== 'image/webp')) {
    throw new Error('参考图需为 PNG、JPEG 或 WebP，处理后每张不超过 2 MiB。')
  }
  return { data, mediaType }
}

export function registerImageTool(ctx: Context, baseURL: string, key: () => Promise<string | undefined>,
  catalog: (key: string) => Promise<PricingRoute[]>, track: (dispose: () => void) => void) {
  const lifetime = new AbortController()
  const jobs = new Map<string, { owner: string; fingerprint: string; started: number; receipt: JobReceipt; done: Promise<void> }>()
  const digest = (value: string) => createHash('sha256').update(value).digest('hex')
  const usageLogs = (requestId?: string) => {
    const url = new URL('/usage-logs/common', baseURL)
    url.searchParams.set('token', 'DSH-Guga')
    if (requestId) url.searchParams.set('requestId', requestId)
    return url.href
  }
  track(() => { lifetime.abort(); jobs.clear() })
  const output = {
    schema: { type: 'string' as const },
    render: (_args: unknown, value: string) => {
      const receipt: JobReceipt = JSON.parse(value)
      const state = { pending: '生图进行中', completed: '已生成图片', incomplete: '未收到图片，请核对站内用量' }[receipt.state]
      const label = [
        '咕嘎 · ' + state + ' · ' + receipt.group + ' / ' + receipt.model,
        '任务 ID ' + receipt.jobId,
        receipt.requestId && '请求 ID ' + receipt.requestId,
        receipt.message, '查看调用记录 ' + receipt.usageLogs,
      ].filter(Boolean).join('\n')
      return [
        { type: 'text' as const, text: label },
        ...(receipt.attachment ? [{ type: 'image' as const, attachment: receipt.attachment }] : []),
        ...(receipt.original ? [{ type: 'file' as const, attachment: receipt.original }] : []),
      ]
    },
  }
  track(ctx.tools.register(defineTool({
    name: 'guga_image_references',
    description: 'List image attachments uploaded by the user in this DSH session. Read-only and free. Use their IDs '
      + 'in guga_generate_image only when the user asked to use those images. No URLs, file paths, or external uploads.',
    parameters: {},
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    isConcurrencySafe: () => true,
    async execute(_args, { agent }) {
      const messages = userImages(agent?.session.deriveMessages() ?? [])
      const latest = new Set(messageImages(messages.at(-1)).map(ref => ref.attachmentId))
      const refs = new Map<string, ImageAttachmentRef>()
      for (const message of messages.toReversed()) {
        for (const ref of messageImages(message)) if (!refs.has(ref.attachmentId)) refs.set(ref.attachmentId, ref)
        if (refs.size >= 30) break
      }
      return JSON.stringify({ images: [...refs.values()].slice(0, 30).map(ref => ({
        id: ref.attachmentId, name: ref.name, width: ref.width, height: ref.height, latest: latest.has(ref.attachmentId),
      })) })
    },
  })))
  track(ctx.tools.register(defineTool({
    name: 'guga_generate_video',
    description: 'Submit one paid MiniMax video using one user-selected image from guga_image_references. Do not retry automatically. Poll guga_video_status with the returned id.',
    parameters: {
      route: { type: 'string', required: true, description: 'Exact video route from guga_catalog.' },
      prompt: { type: 'string', required: true, description: 'Video prompt.' },
      reference_image_id: { type: 'string', required: true, description: 'One uploaded image ID.' },
      seconds: { type: 'number', required: true, description: 'Integer duration from 4 to 15 seconds.' },
      resolution: { type: 'string', required: true, enum: ['480P', '768P'], description: 'Video resolution.' },
    },
    output: { schema: { type: 'string' }, render: (_, value) => [{ type: 'text', text: value }] },
    async execute({ route, prompt, reference_image_id, seconds, resolution }, { signal, agent }) {
      const token = await key()
      if (!token) throw new Error('Connect Guga first.')
      const selected = (await catalog(token)).find(row => row.video && row.id === route)
      if (!selected?.groupRef || selected.groupRef === 'auto') throw new Error('Invalid video route.')
      if (!prompt.trim() || !Number.isInteger(seconds) || seconds < 4 || seconds > 15 ||
          !['480P', '768P'].includes(resolution)) throw new Error('Invalid video parameters.')
      const ref = userImages(agent?.session.deriveMessages() ?? []).flatMap(messageImages)
        .find(item => String(item.attachmentId) === reference_image_id)
      if (!ref) throw new Error('Select a user upload in this session.')
      const image = await readReference(ctx.attachments, ref, signal)
      const body = new FormData()
      body.set('model', selected.model)
      body.set('prompt', prompt.trim())
      body.set('seconds', String(seconds))
      body.set('size', resolution)
      body.set('input_reference', new Blob([new Uint8Array(image.data)], { type: image.mediaType }), 'reference.' + formats[image.mediaType])
      const response = await fetch(baseURL + '/v1/videos', { method: 'POST', signal, redirect: 'error', body,
        headers: { ...attributionHeaders(), ...groupHeaders(selected.groupRef), authorization: 'Bearer ' + token } })
      if (!response.ok) throw new Error('Video submission HTTP ' + response.status + '. Check usage before retrying.')
      return JSON.stringify(await response.json())
    },
  })))
  track(ctx.tools.register(defineTool({
    name: 'guga_video_status',
    description: 'Check a previously submitted Guga video without submitting a new job.',
    parameters: { id: { type: 'string', required: true, description: 'Video task ID.' } },
    output: { schema: { type: 'string' }, render: (_, value) => [{ type: 'text', text: value }] },
    isConcurrencySafe: () => true,
    async execute({ id }, { signal }) {
      const token = await key()
      if (!token || !/^[a-zA-Z0-9_-]{1,256}$/.test(id)) throw new Error('Invalid video ID or missing account.')
      const response = await fetch(baseURL + '/v1/videos/' + id, { signal, redirect: 'error',
        headers: { ...attributionHeaders(), authorization: 'Bearer ' + token } })
      if (!response.ok) throw new Error('Video status HTTP ' + response.status)
      return JSON.stringify(await response.json())
    },
  })))
  track(ctx.tools.register(defineTool({
    name: 'guga_generate_image',
    description: 'Submit one paid text-to-image request with the connected Guga account. First query guga_catalog with '
      + 'kind="image" and follow the image rules for the exact route (group and model). For reference images or edits, '
      + 'use reference_image_ids from guga_image_references, or use_latest_uploads for images on the latest user message. '
      + 'Only include reference images the user asked to use. Call this once, then call '
      + 'guga_image_status in a separate tool call using jobId. If submission times out, call guga_image_status without '
      + 'job_id to find the latest job. For timeout, incomplete delivery or large response, check the usage logs and '
      + 'share the receipt. Never resubmit or use raw HTTP/code to work around a failed delivery without fresh user approval.',
    parameters: {
      route: { type: 'string', required: true, description: 'Exact image route ID from guga_catalog, including its group.' },
      prompt: { type: 'string', required: true, description: 'Text prompt for one new image.' },
      size: { type: 'string', description: 'Output size from the route’s image rules. Omit for the route default.' },
      aspect_ratio: { type: 'string', description: 'Width:height from the route’s image rules.' },
      negative_prompt: { type: 'string', description: 'NovelAI only, up to 8000 characters. Omit for all other models. Empty values are ignored.' },
      reference_image_ids: { type: 'array', items: { type: 'string' }, description: 'Ordered image IDs from guga_image_references.' },
      use_latest_uploads: { type: 'boolean', description: 'Use the images attached to the latest user message in order.' },
      new_generation: { type: 'boolean', description: 'True only if the user explicitly requested a fresh paid generation with the same parameters.' },
    },
    timeoutMs: 30_000,
    output,
    async execute({ route, prompt, size, aspect_ratio, negative_prompt, reference_image_ids, use_latest_uploads, new_generation }, { signal, agent }) {
      const token = await key()
      if (!token) throw new Error('请先连接咕嘎账号。')
      const routes = await catalog(token)
      const selected = routes.find(row => row.id === route && row.imageWire && row.groupRef && row.groupRef !== 'auto')
      if (!selected) throw new Error('该生图路由不可用，请先查询 guga_catalog。')
      const text = prompt.trim()
      if (!text || text.length > imagePromptLimit) throw new Error('生图提示词须为 1 至 8000 字符。')
      const options = { size, aspect_ratio, negative_prompt }
      const settings = imageSettings(selected, options)
      const maxReferences = imageReferenceLimit(selected)
      let refs: ImageAttachmentRef[] = []
      if (use_latest_uploads || reference_image_ids?.length) {
        if (!maxReferences) throw new Error('该模型分组不支持参考图。')
        if (use_latest_uploads && reference_image_ids?.length) throw new Error('请从最新上传图片和指定参考图中选择一种。')
        if ((reference_image_ids?.length ?? 0) > maxReferences) throw new Error('参考图数量超过该分组限制。')
        const messages = userImages(agent?.session.deriveMessages() ?? [])
        if (use_latest_uploads) {
          refs = messageImages(messages.at(-1))
        } else {
          const available = new Map(messages.flatMap(messageImages).map(ref => [String(ref.attachmentId), ref]))
          refs = [...new Set(reference_image_ids)].map(id => {
            const ref = available.get(id)
            if (!ref) throw new Error('参考图不在当前会话的用户上传记录中。')
            return ref
          })
        }
        if (!refs.length || refs.length > maxReferences) throw new Error('请上传参考图并满足该分组的图片数量限制。')
      }
      const references = await Promise.all(refs.map(ref => readReference(ctx.attachments, ref, signal)))
      const owner = digest(JSON.stringify([token, agent?.session.id]))
      const fingerprint = digest(JSON.stringify([route, text, settings, negative_prompt?.trim() ?? '', refs.map(ref => ref.attachmentId)]))
      signal.throwIfAborted()
      lifetime.signal.throwIfAborted()
      const now = Date.now()
      for (const [id, job] of jobs) {
        if (job.receipt.state !== 'pending' && now - job.started > 30 * 60_000) jobs.delete(id)
      }
      const previous = [...jobs.values()].reverse().find(job => job.owner === owner && job.fingerprint === fingerprint)
      if (previous && (previous.receipt.state === 'pending' || !new_generation)) {
        if (previous.receipt.state === 'incomplete') {
          return JSON.stringify({ ...previous.receipt, reused: true,
            message: [previous.receipt.message, '已返回上次任务回执，未再次提交。请先核对用量，用户确认重新付费生成后再设置 new_generation=true。'].filter(Boolean).join(' ') })
        }
        return JSON.stringify(previous.receipt)
      }
      const jobId = randomUUID()
      const receipt: JobReceipt = { jobId, state: 'pending', model: selected.model, group: selected.group, usageLogs: usageLogs() }
      const done = generateImage(fetch, baseURL, token, routes, ctx.attachments, route, text, lifetime.signal, options, requestId => {
        receipt.requestId = requestId
        receipt.usageLogs = usageLogs(requestId)
      }, downloadImage, references).then(
        result => { Object.assign(receipt, result, { state: 'completed' }) },
        error => { Object.assign(receipt, { state: 'incomplete',
          message: error instanceof GatewayError ? error.message : '图片接收中断，请先查询扣费记录。' }) },
      )
      jobs.set(jobId, { owner, fingerprint, started: now, receipt, done })
      return JSON.stringify(receipt)
    },
  })))
  track(ctx.tools.register(defineTool({
    name: 'guga_image_status',
    description: 'Check a submitted Guga image job and return its image or a usage log receipt. This never generates or '
      + 'charges for a new image. If pending, poll in another tool call. On incomplete delivery, show the request ID '
      + 'and usage log link to the user. A missing job after a DSH restart requires checking usage logs before any new call.',
    parameters: {
      job_id: { type: 'string', description: 'Previously returned jobId. Omit to find the latest job in this session.' },
      wait: { type: 'boolean', description: 'Wait up to 15 seconds for a pending job. Defaults to true.' },
    },
    timeoutMs: 25_000,
    output,
    isConcurrencySafe: () => true,
    async execute({ job_id, wait }, { signal, agent }) {
      const token = await key()
      if (!token) throw new Error('请先连接咕嘎账号。')
      const owner = digest(JSON.stringify([token, agent?.session.id]))
      const job = job_id ? jobs.get(job_id) : [...jobs.values()].reverse().find(job => job.owner === owner)
      if (!job || job.owner !== owner) throw new Error('当前会话无该生图回执。请先查询用量记录 ' + usageLogs())
      if (job.receipt.state === 'pending' && wait !== false) {
        const timer = new AbortController()
        try {
          await Promise.race([job.done, delay(15_000, undefined, { signal: AbortSignal.any([timer.signal, signal]) })])
        } finally { timer.abort() }
      }
      signal.throwIfAborted()
      return JSON.stringify(job.receipt)
    },
  })))
}
