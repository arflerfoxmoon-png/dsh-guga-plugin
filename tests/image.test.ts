import { describe, expect, it, vi } from 'vitest'
import { catalogPage } from '../src/host/catalog-tool.ts'
import { imageURL, isPublicImageAddress } from '../src/host/image-download.ts'
import { generateImage, registerImageTool } from '../src/host/image-tool.ts'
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

describe('image tool optional fields and delivery', () => {
  const geminiChat = routes.find(row => row.model === 'gemini-3.1-flash-image')!
  const geminiNative = { ...geminiChat, imageWire: 'gemini-image' as const }
  const ordinary = routes.find(row => row.model === 'gpt-image-2')!
  const flare = routes.find(row => row.model === 'gpt-image-2.5-flare')!
  const nai = routes.find(row => row.imageWire === 'novelai-image')!
  const reference = [{ data: bytes, mediaType: 'image/png' as const }]
  const attachments = {
    saveImage: async () => ({ mediaType: 'image/png', bytes: bytes.length }) as never,
    saveFile: vi.fn(),
  }
  const signal = new AbortController().signal
  const response = () => new Response(' \n\n' + JSON.stringify({ data: [{ b64_json: png }] }),
    { headers: { 'content-type': 'application/json', 'x-oneapi-request-id': 'image-fixture' } })

  for (const route of [geminiChat, geminiNative, ordinary, flare, nai]) {
    it.each(['', '  \r\n\t\u3000'])('omits blank negative_prompt on ' + route.imageWire + ' ' + route.model + ' (%j)', async negative_prompt => {
      for (const inputs of [[], reference]) {
        const fetcher = vi.fn<typeof fetch>(async () => response())
        const result = await generateImage(fetcher, baseURL, 'fixture', [route], attachments, route.id, 'draw',
          signal, { negative_prompt }, undefined, undefined, inputs)
        expect(fetcher).toHaveBeenCalledTimes(1)
        const init = fetcher.mock.calls[0]![1]!
        expect(new Headers(init.headers).get('x-guga-image-keepalive')).toBe(['openai-image', 'gemini-chat-image'].includes(route.imageWire!) ? '1' : null)
        expect(new Headers(init.headers).get('x-guga-image-compact')).toBe(route.imageWire === 'openai-image' ? '1' : null)
        if (init.body instanceof FormData) {
          expect(init.body.has('negative_prompt')).toBe(false)
        } else {
          expect(String(init.body)).not.toContain('negative_prompt')
        }
        expect(result.requestId).toBe('image-fixture')
        expect(result.attachment).toBeDefined()
      }
    })
  }

  it('keeps a valid NovelAI negative prompt at the limit and rejects invalid ones before sending', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => response())
    const submit = (route: typeof ordinary, negative_prompt: string) =>
      generateImage(fetcher, baseURL, 'fixture', [route], attachments, route.id, 'draw', signal, { negative_prompt })
    await expect(submit(geminiChat, 'visible')).rejects.toThrow(/NovelAI/)
    await expect(submit(geminiNative, 'visible')).rejects.toThrow(/NovelAI/)
    await expect(submit(ordinary, 'visible')).rejects.toThrow(/NovelAI/)
    await expect(submit(nai, 'n'.repeat(8001))).rejects.toThrow(/8000/)
    expect(fetcher).not.toHaveBeenCalled()
    await submit(nai, 'n'.repeat(8000))
    const msg = JSON.parse(String(fetcher.mock.calls[0]![1]!.body)).messages[0]
    expect(JSON.parse(msg.content).negative_prompt).toBe('n'.repeat(8000))
  })

  it('treats a terminal error after a JSON heartbeat as a failure without replaying the charge or displaying the raw upstream text', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('\n\n{"error":{"message":"private upstream text"}}',
      { headers: { 'content-type': 'application/json', 'x-oneapi-request-id': 'failed-image' } }))
    const seen = vi.fn()
    const error = await generateImage(fetcher, baseURL, 'fixture', [ordinary], attachments, ordinary.id, 'test', signal, {}, seen)
      .catch((e: Error) => e)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('生图失败')
    expect((error as Error).message).not.toContain('private upstream text')
    expect(seen).toHaveBeenCalledWith('failed-image')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('accepts a blank field in the registered tool, reuses the same job when omitted and never automatically duplicates a paid call', async () => {
    type Tool = { name: string; execute: (args: object, env: { signal: AbortSignal }) => Promise<string> }
    const tools = new Map<string, Tool>()
    const dispose: Array<() => void> = []
    const ctx = { attachments, tools: { register(tool: Tool) { tools.set(tool.name, tool); return () => tools.delete(tool.name) } } }
    const fetcher = vi.fn<typeof fetch>(async () => response())
    vi.stubGlobal('fetch', fetcher)
    try {
      registerImageTool(ctx as never, baseURL, async () => 'fixture', async () => [geminiChat], fn => dispose.push(fn))
      const tool = tools.get('guga_generate_image')!
      const params = { route: geminiChat.id, prompt: 'draw' }
      const receipt = JSON.parse(await tool.execute({ ...params, negative_prompt: ' \t ' }, { signal }))
      const next = JSON.parse(await tool.execute(params, { signal }))
      expect(next.jobId).toBe(receipt.jobId)
      const status = JSON.parse(await tools.get('guga_image_status')!.execute({ job_id: receipt.jobId }, { signal }))
      expect(status.state).toBe('completed')
      expect(fetcher).toHaveBeenCalledTimes(1)
      expect(String(fetcher.mock.calls[0]![1]!.body)).not.toContain('negative_prompt')
    } finally {
      dispose.forEach(fn => fn())
      vi.unstubAllGlobals()
    }
  })

  it('explains why a failed receipt was reused and only creates the next job on explicit approval', async () => {
    type Tool = { name: string; execute: (args: object, env: { signal: AbortSignal }) => Promise<string> }
    const tools = new Map<string, Tool>()
    const dispose: Array<() => void> = []
    const ctx = { attachments, tools: { register(tool: Tool) { tools.set(tool.name, tool); return () => tools.delete(tool.name) } } }
    const fetcher = vi.fn<typeof fetch>(async () => response()).mockResolvedValueOnce(new Response('\n{"error":{"code":"timeout"}}'))
    vi.stubGlobal('fetch', fetcher)
    try {
      registerImageTool(ctx as never, baseURL, async () => 'fixture', async () => [ordinary], fn => dispose.push(fn))
      const submit = async (new_generation?: boolean) => JSON.parse(await tools.get('guga_generate_image')!.execute(
        { route: ordinary.id, prompt: 'draw', ...(new_generation === undefined ? {} : { new_generation }) }, { signal }))
      const status = async (job_id: string) => JSON.parse(await tools.get('guga_image_status')!.execute({ job_id }, { signal }))
      const first = await submit()
      expect(await status(first.jobId)).toMatchObject({ state: 'incomplete' })
      const repeat = await submit()
      expect(repeat).toMatchObject({ jobId: first.jobId, state: 'incomplete', reused: true })
      expect(repeat.message).toContain('未再次提交')
      expect(fetcher).toHaveBeenCalledTimes(1)
      const retry = await submit(true)
      expect(retry.jobId).not.toBe(first.jobId)
      expect(await status(retry.jobId)).toMatchObject({ state: 'completed' })
      expect(fetcher).toHaveBeenCalledTimes(2)
    } finally {
      dispose.forEach(fn => fn())
      vi.unstubAllGlobals()
    }
  })

})

describe('consolidated image families', () => {
  const names = ['GPT-Image-按次', 'Nano-Banana-按次', 'Krea2']
  const merged = parsePricing({ data: [
    ...models([...gpt, ...gpt.map(name => name + '-4k')], ['image-generation'], [names[0]!]),
    ...models(['gemini-3-pro-image', 'gemini-nano-banana-3-8k'], ['image-generation'], [names[1]!]),
    ...models(['krea-2-large', 'krea-2-medium', 'krea-2-turbo'], ['image-generation'], [names[2]!]),
  ], group_refs: Object.fromEntries(names.map((s, i) => [s, '#' + (i + 8)])) }, defaultCurrency)

  it.each(merged.map(route => [route.model, route] as const))('%s submits one request with the selected tier', async (model, route) => {
    const attachments = { saveImage: vi.fn(async () => ({ bytes: bytes.length }) as never), saveFile: vi.fn() }
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ data: [{ b64_json: png }] }))
    const krea = model.startsWith('krea-')
    const gptImage = model.startsWith('gpt-image')
    await generateImage(fetcher, baseURL, 'fixture', [route], attachments, route.id, 'sky', new AbortController().signal, { aspect_ratio: '16:9' })
    expect(fetcher).toHaveBeenCalledOnce()
    const init = fetcher.mock.calls[0]![1]!
    const body = JSON.parse(String(init.body))
    expect(body.model).toBe(model)
    expect(new Headers(init.headers).get('x-guga-image-keepalive')).toBe('1')
    if (gptImage) {
      expect(body.size).toBe(model.endsWith('-4k') ? '3840x2160' : '1280x720')
      expect(Boolean(body.stream)).toBe(/2\.[56]/.test(model))
    } else if (krea) {
      expect(body).toMatchObject({ size: '1K', response_format: 'b64_json', aspect_ratio: '16:9' })
    } else {
      expect(body.image_config.image_size).toBe(model.endsWith('-8k') ? '8K' : '1K')
    }
  })
})
