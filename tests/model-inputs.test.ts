import { expect, it, vi } from 'vitest'
import type { GenerateOptions } from '@deepseek-ai/dsh-llm'
import { GugaAdapter } from '../src/host/adapter.ts'
import { catalogPage } from '../src/host/catalog-tool.ts'
import { modelCaps, readMeta } from '../src/host/model-caps.ts'
import { defaultCurrency, parsePricing } from '../src/host/pricing.ts'
import { prepare, serialize } from '../src/host/wire-request.ts'

const vision = ['text', 'image']

it('recognizes the published vision families without inferring that every Flash or GLM model supports pictures', () => {
  const ids = [
    'DeepSeek/DeepSeek-V4.1-Flash', 'deepseek-v4.1-flash-1214', 'deepseek-flash', 'deepseek-v4-flash',
    'deepseek-v4-flash-vision-exp', 'deepseek-flash@effort:max', 'deepseek-v4.1-flash-1214-high',
    'glm-5.3-flash', 'glm-5.4', 'kimi-k3.1-pro', 'kimi-k3.2-flash', 'MiniMax-M4',
    '[次]gemini-4-helium-ais', '[次]gemini-4-carbon-ais', '[次]gemini-3.8-flash',
    'gpt-6.3-astra', 'claude-sonnet-5-5', 'qwen3-vl-plus',
  ]
  expect(ids.filter(id => !modelCaps(id, []).input?.includes('image'))).toEqual([])
  for (const id of ['glm-5.3', 'deepseek-r1', 'deepseek-v4-pro', 'deepseek-v4-pro-low']) {
    expect(modelCaps(id, []).input).toEqual(['text'])
  }
  for (const id of ['deepseek-v4.1-flash-private', 'next-flash', 'new-model']) {
    expect(modelCaps(id, []).input).toBeUndefined()
  }
})

it('honors valid declarations while ignoring malformed aliases and output-only metadata', () => {
  for (const row of [
    { input_modalities: [], inputModalities: ['TEXT', 'Image', 'image'] },
    { input: [], input_modalities: 'text, image' }, { modalities: { input: ['text', 'image'] } },
    { architecture: { input_modalities: ['text', 'image', 'video'] } },
    { capabilities: ['reasoning', 'Vision'] }, { capabilities: { image_input: true } }, { supportsVision: true },
  ]) {
    expect(modelCaps('future', [], readMeta(row)).input).toEqual(vision)
  }
  for (const row of [{ input: [] }, { input_modalities: [null, 1] }, { input: 'abc' }, { output_modalities: ['image'] }]) {
    expect(modelCaps('deepseek-flash', [], readMeta(row)).input).toEqual(vision)
    expect(modelCaps('unknown', [], readMeta(row)).input).toBeUndefined()
  }
  for (const row of [{ input_modalities: ['text'] }, { supports_vision: false }, { capabilities: { vision: false } }]) {
    expect(modelCaps('deepseek-flash', ['Vision'], readMeta(row)).input).toEqual(['text'])
  }
  expect(modelCaps('new', ['no vision']).input).toEqual(['text'])
  expect(modelCaps('new', ['图片输入']).input).toEqual(vision)
  expect(modelCaps('new', ['image-generation', 'revision']).input).toBeUndefined()
  expect(modelCaps('deepseek-flash', [], undefined, { input: ['text'] }).input).toEqual(['text'])
  expect(modelCaps('x', [], { input: ['text'] }, { input: ['text'] }, { input: ['text', 'image'] }).input).toEqual(vision)
})

it('agrees across cold resolution, grouped catalog, automatic selection and tool discovery without touching the network', async () => {
  const model = 'deepseek-v4.1-flash-1214'
  const rows = parsePricing({
    group_refs: { public: 1, restricted: 2 }, auto_groups: ['public'],
    data: [
      { model_name: model, enable_groups: ['public'], context_length: 1048576, supported_endpoint_types: ['openai'] },
      { model_name: model, enable_groups: ['restricted'], input_modalities: ['text'] },
    ],
  }, defaultCurrency)
  const fetcher = vi.fn<typeof fetch>()
  const attachments = vi.fn(() => undefined)
  let loaded = false
  const adapter = new GugaAdapter({
    key: async () => 'test', routes: async () => rows, cachedRoutes: () => loaded ? rows : [],
    endpoint: () => 'https://example.invalid', disabled: () => [], meta: () => ({}),
    antiDegrade: () => false, attachments, fetcher,
  })
  expect((await adapter.resolveModel('guga', rows[0].id)).inputModalities).toEqual(vision)
  loaded = true
  const expected = [vision, vision, ['text']]
  expect((await adapter.listModels('guga')).map(r => r.inputModalities)).toEqual(expected)
  expect(catalogPage(rows, { kind: 'chat' }).models?.map(r => r.chat?.inputs)).toEqual(expected)
  expect((await adapter.resolveModel('guga', rows[0].id)).context?.contextWindow).toBe(1048576)
  loaded = false
  const options = { provider: 'guga', model: rows[2].id, messages: [
    { role: 'user', content: [{ type: 'image', attachment: { attachmentId: 'x' } }] },
  ] } as unknown as GenerateOptions
  await expect(adapter.stream(options).next()).rejects.toThrow('仅支持文字输入')
  expect(attachments).not.toHaveBeenCalled()
  expect(fetcher).not.toHaveBeenCalled()
})

it('keeps the exact model, pictures, tool results and user text on the OpenAI-compatible chat wire', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF7kAAAAASUVORK5CYII='
  const readImageRequest = vi.fn(async () => ({ data: Buffer.from(png, 'base64'), mediaType: 'image/png' }))
  const image = { type: 'image', attachment: { attachmentId: 'sample', width: 1, height: 1, bytes: 68, mediaType: 'image/png' } }
  const request = { model: 'group::deepseek-v4.1-flash-1214', messages: [
    { role: 'user', content: [{ type: 'text', text: 'read this' }, image] },
    { role: 'assistant', source: { provider: 'guga', model: 'other' }, content: [{ type: 'tool-call', id: 'a', name: 'read', arguments: '{}' }] },
    { role: 'tool', toolCallId: 'a', content: [image] },
  ] } as unknown as GenerateOptions
  const options = await prepare(request, 'chat', { readImageRequest } as unknown as Parameters<typeof prepare>[2])
  const part = { type: 'image_url', image_url: { url: 'data:image/png;base64,' + png } }
  expect(serialize('chat', options)).toMatchObject({
    model: 'deepseek-v4.1-flash-1214', messages: [
      { role: 'user', content: [{ type: 'text', text: 'read this' }, part] },
      { role: 'assistant' }, { role: 'tool', tool_call_id: 'a' }, { role: 'user', content: [part] },
    ],
  })
  expect(readImageRequest).toHaveBeenCalledTimes(1)
})
