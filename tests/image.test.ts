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
