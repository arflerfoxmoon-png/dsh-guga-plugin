import { describe, expect, it, vi } from 'vitest'
import { catalogPage } from '../src/host/catalog-tool.ts'
import { imageURL, isPublicImageAddress } from '../src/host/image-download.ts'
import { generateImage } from '../src/host/image-tool.ts'
import { defaultCurrency, parsePricing } from '../src/host/pricing.ts'

const baseURL = 'https://guga.example'
const gpt = ['gpt-image-2', 'gpt-image-2.5-flare', 'gpt-image-2.5-sunburst', 'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']
const gemini = ['gemini-3-pro-image', 'gemini-3-pro-image-preview', 'gemini-3.1-flash-image', 'gemini-3.1-flash-image-preview']
const novel = ['nai-diffusion-4-5-curated', 'nai-diffusion-4-5-full', 'nai-diffusion-5-curated', 'nai-diffusion-5-full']
const groups = ['GPT-image2.5-0.12￥/张', 'GPT-image2.5-4K-0.18￥/张', 'Gemini-image-0.12¥/张', 'NovelAI-4.5-0.06¥/张', 'NovelAI-5-0.12¥/张']
const models = (names: string[], endpoints: string[], enableGroups: string[]) => names.map(model_name => ({
  model_name, supported_endpoint_types: endpoints, enable_groups: enableGroups, quota_type: 1, model_price: .02,
}))
const routes = parsePricing({
  data: [
    ...models(gpt, ['openai', 'image-generation'], groups.slice(0, 2)),
    ...models(gemini, ['openai'], [groups[2]!]),
    ...models(novel.slice(0, 2), ['openai', 'image-generation'], [groups[3]!]),
    ...models(novel.slice(2), ['openai', 'image-generation'], [groups[4]!]),
  ],
  group_refs: Object.fromEntries(groups.map((name, index) => [name, '#' + (index + 1)])),
}, defaultCurrency)
const png = 'iVBORw0KGgoAAAANSUhEUgAAADAAAAAgCAIAAADbtmxLAAAAN0lEQVR4nO3OQQ0AMAgEMDxhEGXTNhccjyYV0Op5p1R8ICQkJJQeCAkJCaUHQkJCQumBkJDQsg/Hz6Z5yE/jDAAAAABJRU5ErkJggg=='
const bytes = Buffer.from(png, 'base64')

describe('Guga production image route shapes', () => {
  expect(catalogPage(routes, { kind: 'image' }).total).toBe(18)
  it.each(routes.map(route => [route.id, route] as const))('%s returns an attachment', async (_id, route) => {
    const groupIndex = groups.indexOf(route.group)
    const url = 'https://cdn.example/picture.png'
    const getImage = vi.fn(async (_url: URL, _signal: AbortSignal) => bytes)
    const attachment = { mediaType: 'image/png', bytes: groupIndex === 1 ? 1 : bytes.length }
    const original = { name: 'original-guga-image.png' }
    const attachments = {
      saveImage: vi.fn(async () => attachment as never),
      saveFile: vi.fn(async () => original as never),
    }
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const body = JSON.parse(String(init?.body))
      expect(new Headers(init?.headers).get('x-guga-group')).toBe('#' + (groupIndex + 1))
      const options = { headers: { 'x-oneapi-request-id': 'req-test' } }
      if (groupIndex < 2) {
        expect(input).toBe(baseURL + '/v1/images/generations')
        expect(body).toMatchObject({ model: route.model, n: 1, response_format: 'b64_json',
          size: groupIndex ? '3840x2160' : '1024x1536' })
        return Response.json({ data: groupIndex ? [{ url }] : [{ b64_json: png }] }, options)
      }
      if (groupIndex === 2) {
        expect(input).toBe(baseURL + '/v1/chat/completions')
        expect(body).toMatchObject({ modalities: ['image', 'text'], image_config: { image_size: '2K', aspect_ratio: '16:9' } })
        const image = route.model.endsWith('-preview') ? { content: '![generated](' + url + ')' }
          : { images: [{ image_url: { url: 'data:image/png;base64,' + png } }] }
        return Response.json({ choices: [{ message: image }] }, options)
      }
      expect(input).toBe(baseURL + '/v1/chat/completions')
      expect(JSON.parse(body.messages[0].content)).toMatchObject({ n_samples: 1, negative_prompt: 'text', size: [576, 384] })
      if (groupIndex === 4) return Response.json({ choices: [{ message: { content: '![generated](data:image/png;base64,' + png + ')' } }] }, options)
      return new Response(bytes, { headers: { ...options.headers, 'content-type': 'image/png' } })
    })
    const requestOptions = groupIndex === 0 ? { aspect_ratio: '2:3' }
      : groupIndex === 1 ? { aspect_ratio: '16:9' }
      : groupIndex === 2 ? { size: '2K', aspect_ratio: '16:9' }
      : { size: '0.5K', aspect_ratio: '3:2', negative_prompt: 'text' }
    const result = await generateImage(fetcher, baseURL, 'fixture', routes, attachments, route.id, 'a pencil', new AbortController().signal,
      requestOptions, undefined, getImage)
    expect(result).toMatchObject({ attachment, requestId: 'req-test' })
    expect(attachments.saveImage).toHaveBeenCalledWith({ data: bytes, mediaType: 'image/png', name: 'guga-image.png' })
    if (groupIndex === 1) expect(result.original).toEqual(original)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})

it('accepts only HTTPS public image targets', () => {
  for (const value of ['http://cdn.example/a', 'https://localhost/a', 'https://127.0.0.1/a', 'https://169.254.169.254/a',
    'https://[::ffff:127.0.0.1]/a', 'https://cdn.example:444/a', 'https://user:secret@cdn.example/a']) expect(imageURL(value)).toBeUndefined()
  for (const value of ['10.9.0.1', '192.168.0.1', 'fc00::1', 'fe80::1', '::ffff:10.0.0.1']) expect(isPublicImageAddress(value)).toBe(false)
  expect(isPublicImageAddress('8.8.8.8')).toBe(true)
  expect(imageURL('https://cdn.example/a?signature=abc')?.search).toBe('?signature=abc')
})

it.each([
  ['GPT standard', routes.find(route => route.model === 'gpt-image-2.6-flare' && route.group === groups[0])!, false],
  ['GPT 4K', routes.find(route => route.model === 'gpt-image-2' && route.group === groups[1])!, false],
  ['Gemini OpenAI', routes.find(route => route.model === 'gemini-3.1-flash-image')!, false],
  ['Gemini native', { ...routes.find(route => route.model === 'gemini-3.1-flash-image')!, imageWire: 'gemini-image' as const }, true],
] as const)('%s sends reference attachments on its edit endpoint', async (_name, route, native) => {
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    if (route.imageWire === 'openai-image') {
      expect(input).toBe(baseURL + '/v1/images/edits')
      expect(new Headers(init?.headers).get('content-type')).toBeNull()
      const body = init?.body as FormData
      expect(body.get('model')).toBe(route.model)
      expect(body.get('response_format')).toBe('b64_json')
      expect(body.getAll('image[]')).toHaveLength(2)
      expect((body.get('image[]') as File).type).toBe('image/png')
      expect(Buffer.from(await (body.get('image[]') as File).arrayBuffer())).toEqual(bytes)
    } else {
      const body = JSON.parse(String(init?.body))
      if (native) {
        expect(input).toBe(baseURL + '/v1beta/models/' + route.model + ':generateContent')
        expect(body.contents[0].parts[1]).toEqual({ inlineData: { data: png, mimeType: 'image/png' } })
      } else {
        expect(input).toBe(baseURL + '/v1/chat/completions')
        expect(body.messages[0].content[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/png;base64,' + png } })
      }
    }
    return Response.json({ data: [{ b64_json: png }] })
  })
  const attachments = { saveImage: vi.fn(async () => ({ mediaType: 'image/png', bytes: bytes.length }) as never), saveFile: vi.fn() }
  const ref = { data: bytes, mediaType: 'image/png' } as const
  await expect(generateImage(fetcher, baseURL, 'fixture', [route], attachments, route.id, 'Change the background',
    new AbortController().signal, {}, undefined, undefined, [ref, ref])).resolves.toMatchObject({ attachment: { bytes: bytes.length } })
  expect(fetcher).toHaveBeenCalledOnce()
})

it('rejects two references on the NovelAI drawing route without sending a paid request', async () => {
  const route = routes.find(route => route.model === 'nai-diffusion-5-full')!
  const fetcher = vi.fn<typeof fetch>()
  await expect(generateImage(fetcher, baseURL, 'fixture', [route], { saveImage: vi.fn(), saveFile: vi.fn() },
    route.id, 'test', new AbortController().signal, {}, undefined, undefined, [{ data: bytes, mediaType: 'image/png' }, { data: bytes, mediaType: 'image/png' }]))
    .rejects.toThrow('不支持')
  expect(fetcher).not.toHaveBeenCalled()
})

it.each(novel)('sends %s edits as multipart and preserves negative prompts', async model => {
  const route = routes.find(row => row.model === model)!
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({ data: [{ b64_json: png }] }))
  await generateImage(fetcher, baseURL, 'fixture', [route], {
    saveImage: vi.fn(async () => ({ bytes: bytes.length }) as never), saveFile: vi.fn(),
  }, route.id, 'edit', new AbortController().signal, { negative_prompt: 'dogs' }, undefined, undefined,
  [{ data: bytes, mediaType: 'image/png' }])
  const [url, init] = fetcher.mock.calls[0]!
  expect(url).toBe(baseURL + '/v1/images/edits')
  const form = init!.body as FormData
  expect(form.get('image')).toBeInstanceOf(Blob)
  expect(form.get('negative_prompt')).toBe('dogs')
  expect(form.get('size')).toBe('1024x1024')
})

it('separates video, banana references and current GPT sizes from chat', () => {
  const group = 'GPT-image-0.12￥/张'
  const rows = parsePricing({ data: [
    ...models(['minimax-h3-lh'], ['openai-video'], [group]),
    ...models(['gemini-nano-banana-3', 'gpt-image-2.6-flare'], ['image-generation'], [group]),
  ], group_refs: { [group]: '#1' } }, defaultCurrency)
  expect(catalogPage(rows, { kind: 'chat' }).total).toBe(0)
  expect(catalogPage(rows, { kind: 'video' }).models).toMatchObject([{ video: { tool: 'guga_generate_video' } }])
  expect(catalogPage(rows, { model: 'banana' }).models).toMatchObject([{ image: { referenceImages: true } }])
  expect(catalogPage(rows, { model: 'flare' }).models).toMatchObject([{ image: { defaultSize: '1024x1024' } }])
})

it.each(['flare', 'sunburst'])('reads %s final SSE image after a heartbeat', async suffix => {
  const route = routes.find(row => row.model === 'gpt-image-2.6-' + suffix)!
  const fetcher = vi.fn<typeof fetch>(async () => new Response(
    ': ping\n\ndata: {"type":"image_generation.partial_image","b64_json":"bad"}\n\ndata: {"type":"image_generation.completed","b64_json":"' + png + '"}\n\ndata: [DONE]\n\n',
    { headers: { 'content-type': 'text/event-stream' } }))
  await generateImage(fetcher, baseURL, 'fixture', [route], {
    saveImage: vi.fn(async () => ({ bytes: bytes.length }) as never), saveFile: vi.fn(),
  }, route.id, 'draw', new AbortController().signal)
  expect(JSON.parse(String(fetcher.mock.calls[0]![1]!.body)).stream).toBe(true)
  expect(fetcher).toHaveBeenCalledOnce()
})
