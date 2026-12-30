import { expect, test } from 'vitest'
import { modelCaps, readMeta, windowLabel } from '../src/host/model-caps.ts'
import { catalogPage } from '../src/host/catalog-tool.ts'
import { defaultCurrency, parsePricing } from '../src/host/pricing.ts'
import { GugaAdapter } from '../src/host/adapter.ts'

test('GPT extended windows respect route metadata and overrides', () => {
  for (const name of ['openai/GPT-6.3-astra', 'gpt-6.2-sol', 'gpt-6-astra', 'gpt-5.6-terra'])
    expect(modelCaps(name, []).contextWindow).toBe(1_050_000)
  expect(modelCaps('gpt-4o', []).contextWindow).toBe(200_000)
  const caps = (contextWindow: number) => ({ contextWindow })
  expect(modelCaps('gpt-6.3-astra', [], caps(272_000)).contextWindow).toBe(272_000)
  expect(modelCaps('gpt-6.3-astra', [], caps(272_000), caps(400_000), caps(500_000)).contextWindow).toBe(500_000)
})

test('site capacities take precedence over all guesses, including for models not known at build time', () => {
  for (const model of ['deepseek-v4.1-flash', '[次]gemini-4-neon-ais', 'gpt-6.3-astra', 'claude-opus-5-5', 'future-model']) {
    const reported = readMeta({
      context_length: ' 1200000 ', context_window: 777, max_input_tokens: '950000', max_output_tokens: 393216,
    })
    const caps = modelCaps(model, ['1M'], reported, undefined, undefined, 222_000)
    expect(caps).toMatchObject({
      contextWindow: 1_200_000, contextSource: 'catalog', maxInputTokens: 950_000, maxOutputTokens: 393_216,
    })
    expect(caps.maxTokens).toBeUndefined()
    expect(windowLabel(caps)).toBe('1.2m')
    expect(modelCaps(model, [], readMeta({ contextLength: 32_768 })).contextWindow).toBe(32_768)
  }
})

test('malformed aliases cannot mask valid fields, poison overrides or silently coerce to token counts', () => {
  for (const bad of [false, true, [42], -1, 0, 1.5, NaN, Infinity, 2 ** 53, '0x20', '1e6', '1M', '200000x', '  ']) {
    expect(readMeta({ context_length: bad, max_input_tokens: bad, max_output_tokens: bad })).toEqual({})
    const caps = modelCaps('x', [], readMeta({ context_length: bad, contextWindow: 88_888 }), { contextWindow: NaN })
    expect(caps.contextWindow).toBe(88_888)
  }
  for (const key of ['context_length', 'contextLength', 'context_window', 'contextWindow', 'max_context_length', 'maxContextTokens'])
    expect(readMeta({ [key]: '123456' }).contextWindow).toBe(123_456)
  const input = modelCaps('x', [], readMeta({ maxInputTokens: 200_000, maxOutputTokens: 200_000 }), undefined, undefined, 500_000)
  expect(input).toMatchObject({ contextWindow: 200_000, contextSource: 'input' })
  expect(windowLabel(input)).toBe('200k')
  expect(modelCaps('x', [], readMeta({ max_output_tokens: 32_000 })).contextSource).toBe('estimate')
})

test('offline aliases are exact, unknown routes mark estimates and do not confuse prices with window sizes', () => {
  for (const name of ['deepseek-v4.1-flash', 'deepseek-v4.1-flash-1214', 'org/DeepSeek-V4-Pro', 'kimi-k3.1-pro', '[次]gemini-3.8-flash'])
    expect(modelCaps(name, [])).toMatchObject({ contextWindow: 1_048_576, contextSource: 'known' })
  for (const name of ['glm-5.4', 'minimax-m4', 'claude-sonnet-5-5'])
    expect(modelCaps(name, [])).toMatchObject({ contextWindow: 1_000_000, contextSource: 'known' })
  expect(modelCaps('deepseek-v4.1-flash', [], undefined, undefined, undefined, 90_000).contextWindow).toBe(90_000)
  expect(modelCaps('new', ['上下文：1.2m'])).toMatchObject({ contextWindow: 1_200_000, contextSource: 'tag' })
  expect(modelCaps('new', ['Context 128K']).contextWindow).toBe(128_000)
  expect(windowLabel(modelCaps('deepseek-v4.1-flash-private', ['¥1/M', '128k output', '5M/min']))).toBe('≈200k')
})

test('selection, DSH model resolution and catalog tool agree without forcing the maximum output on requests', async () => {
  const data = [
    { model_name: 'deepseek-v4.1-flash', context_length: 1_048_576, max_output_tokens: 393_216 },
    { model_name: 'kimi-k3.2-flash', context_length: 1_048_576, max_output_tokens: 1_048_576 },
    { model_name: 'new', max_input_tokens: 1_200_000, max_tokens: 1_200_000 },
    { model_name: 'legacy', context_window: 200_000, max_tokens: 16_384 },
    { model_name: 'edit', supported_endpoint_types: ['image-edit'] },
    { model_name: 'both', supported_endpoint_types: ['image-generation', 'image-edit'] },
  ].map(row => ({ ...row, enable_groups: ['normal'] }))
  const routes = parsePricing({
    group_refs: { normal: '#1' }, auto_groups: ['normal'], group_ratio: { normal: 0.08 }, data,
  }, defaultCurrency)
  const adapter = new GugaAdapter({
    key: async () => 'test', routes: async () => routes, cachedRoutes: () => routes, endpoint: () => 'https://example.invalid',
    disabled: () => [], meta: () => ({}), antiDegrade: () => false, attachments: () => undefined, fetcher: fetch,
  })
  const list = await adapter.listModels('guga')
  expect(list).toHaveLength(8)
  expect(routes.find(r => r.model === 'both')?.imageWire).toBe('openai-image')
  for (const item of list) {
    expect(await adapter.resolveModel('guga', item.id)).toEqual(item)
    expect(item.defaultMaxTokens).toBe(item.id.endsWith('::legacy') ? 16_384 : undefined)
  }
  expect(list[0].badge?.text).toBe('0.08x · 1m')
  expect(list[0].context?.contextWindow).toBe(1_048_576)
  expect(list[1].badge?.text).toBe('Auto · 1m')
  const page = catalogPage(routes, { kind: 'chat' })
  expect(page.models?.[0].chat).toMatchObject({
    contextWindow: 1_048_576, contextLabel: '1m', contextSource: 'catalog', maxOutputTokens: 393_216,
  })
  expect(page.models?.[4].chat).toMatchObject({ maxInputTokens: 1_200_000, contextLabel: '1.2m', contextSource: 'input' })
})
