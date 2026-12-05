import { randomInt } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import type { ImageAttachmentRef, ImageMediaType } from '@deepseek-ai/dsh-attachment/types'
import { attributionHeaders } from '@deepseek-ai/dsh-llm'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { array, GatewayError, object, str, type Fetch } from './gateway.ts'
import { groupHeaders, type PricingRoute } from './pricing.ts'

const deadline = 150_000
const maxResponseBytes = 24 * 1024 * 1024
const formats = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }

function imageRequest(route: PricingRoute, prompt: string) {
  const { model } = route
  if (route.imageWire === 'gemini-image') {
    return { path: '/v1beta/models/' + encodeURIComponent(model.replace(/^models\//, '')) + ':generateContent',
      body: { contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ['IMAGE'] } } }
  }
  if (route.imageWire === 'novelai-image') {
    const drawing = { prompt, size: [1024, 1024], n_samples: 1, steps: 28, scale: 5, quality: false,
      uc_preset: 'none', seed: randomInt(0x1_0000_0000), sampler: 'k_euler_ancestral', noise_schedule: 'karras', image_format: 'png' }
    return { path: '/v1/chat/completions',
      body: { model, stream: false, messages: [{ role: 'user', content: JSON.stringify(drawing) }] } }
  }
  return { path: '/v1/images/generations',
    body: { model, prompt, n: 1, ...(route.group.toLowerCase().includes('4k') && { size: '4K' }) } }
}

async function boundedJSON(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) throw new GatewayError(502, '咕嘎未返回生图结果')
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > maxResponseBytes) throw new GatewayError(502, '生图响应超出大小限制')
      chunks.push(value)
    }
    return object(JSON.parse(Buffer.concat(chunks).toString('utf8')))
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

function imageData(body: Record<string, unknown>) {
  const image = object(array(body.data)[0])
  const candidate = object(array(body.candidates)[0])
  const parts = array(object(candidate.content).parts)
  const inline = parts.map(part => object(object(part).inlineData ?? object(part).inline_data)).find(part => !!part.data)
  const message = str(object(object(array(body.choices)[0]).message).content)
  const markdown = /!\[[^\]]*\]\((data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+|https:\/\/[^\s)]+)\)/i.exec(message)?.[1]
  const url = str(image.url) || markdown || ''
  const encoded = /^data:image\/[a-z]+;base64,([A-Za-z0-9+/=]+)$/i.exec(url)?.[1]
  return { base64: str(image.b64_json) || str(inline?.data) || encoded, url }
}

function mediaType(bytes: Buffer): ImageMediaType {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg'
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  if (/^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6))) return 'image/gif'
  throw new GatewayError(502, '咕嘎返回的内容不是可显示的图片')
}

export async function generateImage(
  fetcher: Fetch, baseURL: string, key: string, routes: readonly PricingRoute[],
  attachments: Pick<AttachmentStore, 'saveImage'>, id: string, prompt: string, signal: AbortSignal,
) {
  const route = routes.find(route => route.id === id && route.imageWire && route.groupRef && route.groupRef !== 'auto')
  if (!route) throw new Error('该生图路由不可用，请用 guga_catalog 查询当前账号的生图模型和分组。')
  if (!prompt.trim() || prompt.length > 8000) throw new Error('生图提示词须为 1 至 8000 字符。')
  const { path, body } = imageRequest(route, prompt.trim())
  const response = await fetcher(baseURL + path, {
    method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(deadline)]),
    headers: {
      ...attributionHeaders(), ...groupHeaders(route.groupRef), authorization: 'Bearer ' + key,
      'content-type': 'application/json', accept: 'application/json',
      ...(route.imageWire === 'gemini-image' && { 'x-goog-api-key': key }),
    },
    body: JSON.stringify(body),
  }).catch(error => {
    if (signal.aborted) throw error
    throw new GatewayError(502, '咕嘎生图响应中断。请先查看站内用量记录，再决定是否重试。')
  })
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    throw new GatewayError(response.status, `咕嘎生图失败（HTTP ${response.status}）。请检查该分组的可用性或余额。`)
  }
  const result = imageData(await boundedJSON(response))
  signal.throwIfAborted()
  if (result.base64) {
    const bytes = Buffer.from(result.base64, 'base64')
    const type = mediaType(bytes)
    const attachment = await attachments.saveImage({ data: bytes, mediaType: type, name: 'guga-image.' + formats[type] })
    return { model: route.model, group: route.group, attachment }
  }
  if (result.url) {
    let link: URL | undefined
    try { link = new URL(result.url) } catch { /* Reject unrecognized links. */ }
    if (link?.protocol === 'https:' && !link.username && !link.password && link.href.length <= 8192) {
      return { model: route.model, group: route.group, url: link.href }
    }
  }
  throw new GatewayError(502, '咕嘎未返回可显示的图片。请先查看站内用量记录。')
}

export function registerImageTool(ctx: Context, baseURL: string, key: () => Promise<string | undefined>,
  catalog: (key: string) => Promise<PricingRoute[]>, connected: () => boolean) {
  ctx.tools.register(defineTool({
    name: 'guga_generate_image',
    description: 'Generate one image with the connected Guga account when the user asks for an image. This is a paid '
      + 'call on the chosen Guga group. First query guga_catalog with kind="image" and use an exact returned ID. '
      + 'Do not retry an uncertain call automatically. Show the result or share its image link with the user.',
    parameters: {
      route: { type: 'string', required: true, description: 'Exact image route ID from guga_catalog, including its group.' },
      prompt: { type: 'string', required: true, description: 'Text prompt for one new image.' },
    },
    timeoutMs: deadline + 15_000,
    output: {
      schema: { type: 'string' },
      render: (_args, value) => {
        const result: { model: string; group: string; url?: string; attachment?: ImageAttachmentRef } = JSON.parse(value)
        const label = `咕嘎已生成图片 · ${result.group} / ${result.model}`
        if (result.attachment) return [{ type: 'text', text: label }, { type: 'image', attachment: result.attachment }]
        return [{ type: 'text', text: label + '\n' + result.url }]
      },
    },
    async execute({ route, prompt }, { signal }) {
      const token = await key()
      if (!token) throw new Error('请先连接咕嘎账号。')
      const routes = await catalog(token)
      return JSON.stringify(await generateImage(fetch, baseURL, token, routes, ctx.attachments, route, prompt, signal))
    },
  }), { when: connected })
}
