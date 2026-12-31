import type { GenerateOptions } from '@deepseek-ai/dsh-llm'
import { expect, it, vi } from 'vitest'
import { GugaAdapter } from '../src/host/adapter.ts'
import { catalogPage } from '../src/host/catalog-tool.ts'
import { modelCaps, readMeta } from '../src/host/model-caps.ts'
import { defaultCurrency, parsePricing } from '../src/host/pricing.ts'
import { prepare, serialize } from '../src/host/wire-request.ts'
import type { Wire } from '../src/protocol.ts'

const five = ['low', 'medium', 'high', 'xhigh', 'max']
const sparse = ['low', 'high', 'max']
const tests = [
  [five, ['gpt-6.2-astra', 'gpt-6.2-sol', 'openai/GPT-6.3-Astra', 'claude-opus-5-5', 'claude-haiku-5-5',
    'claude-sonnet-5-5', 'kimi-k3.2-flash', 'MiniMax-M4']],
  [sparse, ['kimi-k3.1-pro', 'glm-5.3', 'glm-5.3-flash', 'glm-5.4']],
  [['none', ...sparse], ['deepseek-v4.1-flash-1214', 'DeepSeek-Flash', 'deepseek-v4.1-flash']],
  [['low', 'medium', 'high', 'xhigh'], ['gemini-4-neon', '[次]gemini-4-neon-ais', '[次]gemini-4-hydrogen', 'gemini-4-hydrogen']],
  [['low', 'medium', 'high'], ['[次]gemini-4-carbon-ais', '[次]gemini-3.8-flash']],
  [['minimal', 'low', 'medium', 'high', 'xhigh'], ['[次]gemini-4-helium-ais', 'gemini-helium']],
] as const

it('lists the distinct vendor levels even without a connected catalog', () => {
  for (const [levels, names] of tests) for (const model of names) {
    const meta = modelCaps(model, [])
    expect(meta.reasoning, model).toEqual(levels)
    expect(meta.defaultReasoning, model).toBe(levels.some(x => x === 'medium') ? 'medium' : 'high')
  }
  for (const model of ['gpt-6.3-astra-private', 'gpt-4o', 'unknown', 'glm-5.99', 'gemini-4-future'])
    expect(modelCaps(model, ['Reasoning']).reasoning).toEqual([])
})

it('accepts explicit lists, structured options, supported-effort objects, defaults and negative declarations', () => {
  const selected = (row: object) => modelCaps('gpt-6.3-astra', [], readMeta(row))
  for (const row of [
    { reasoning: ' HIGH，low,high' }, { reasoning: true, reasoning_levels: ['LOW', 'High', 'garbage'] },
    { reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } },
    { supported_reasoning_efforts: [{ reasoning_effort: 'low' }, { reasoning_effort: 'high' }] },
    { reasoning_options: [{ type: 'budget_tokens' }, { type: 'effort', values: ['high', 'low'] }] },
    { capabilities: { reasoning_efforts: ['low', 'high'] } },
  ]) expect(selected(row)).toMatchObject({ reasoning: ['low', 'high'], reasoningSource: 'catalog' })
  expect(selected({ reasoning: { efforts: five, defaultEffort: 'xhigh' } }).defaultReasoning).toBe('xhigh')
  expect(selected({ reasoning: ['high', 'low'], default_reasoning_effort: 'max' }).defaultReasoning).toBe('high')
  for (const row of [{ reasoning: false }, { reasoning_levels: [] }, { supports_reasoning: false }, { reasoning: [] }])
    expect(selected(row)).toMatchObject({ reasoning: [], defaultReasoning: undefined })
  for (const row of [{ reasoning: true }, { reasoning: 'yes' }, { reasoning: [null, {}, 1] }])
    expect(selected(row).reasoning).toEqual(five)
  expect(readMeta({ id: 'deepseek-flash', reasoning_options: [{ type: 'toggle' }, { type: 'effort', values: sparse }] })
    .reasoning).toEqual(['none', ...sparse])
})

function request(model: string, reasoningEffort?: string) {
  return { provider: 'guga', model, reasoningEffort, temperature: 0.5,
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }] } as GenerateOptions
}
async function body(wire: Wire, model: string, effort?: string) {
  return JSON.parse(JSON.stringify(serialize(wire, await prepare(request('test::' + model, effort), wire))))
}

it('serializes xhigh and max independently and keeps optional controls absent if unset', async () => {
  for (const effort of five) {
    const json = await body('responses', 'gpt-6.3-astra', effort)
    expect(json.reasoning).toEqual({ effort, summary: 'auto' })
    expect(json).not.toHaveProperty('reasoning_effort')
    expect(json).not.toHaveProperty('temperature')
    expect(json).not.toHaveProperty('tools')
    expect((await body('chat', 'kimi-k3.2-flash', effort)).reasoning_effort).toBe(effort)
    expect((await body('anthropic', 'claude-opus-5-5', effort)).output_config).toEqual({ effort })
  }
  expect(await body('responses', 'gpt-6.3-astra')).not.toHaveProperty('reasoning')
  expect((await body('responses', 'gpt-6-sol', 'none')).reasoning).toEqual({ effort: 'none' })
  expect(await body('chat', 'unknown')).not.toHaveProperty('reasoning_effort')
})

it('uses DeepSeek thinking switches and Gemini levels without rewriting billing aliases', async () => {
  for (const effort of sparse)
    expect(await body('chat', 'deepseek-v4.1-flash-1214', effort)).toMatchObject({
      thinking: { type: 'enabled' }, reasoning_effort: effort,
    })
  const off = await body('chat', 'deepseek-v4.1-flash', 'none')
  expect(off.thinking).toEqual({ type: 'disabled' })
  expect(off).not.toHaveProperty('reasoning_effort')
  expect(await body('chat', 'deepseek-v4.1-flash')).not.toHaveProperty('thinking')
  expect(await body('anthropic', 'deepseek-v4.1-flash', 'high')).toMatchObject({
    thinking: { type: 'enabled' }, output_config: { effort: 'high' },
  })
  expect(await body('anthropic', 'deepseek-v4.1-flash', 'none')).not.toHaveProperty('output_config')
  expect(await body('chat', '[次]gemini-4-neon-ais', 'xhigh')).toMatchObject({
    model: '[次]gemini-4-neon-ais', reasoning_effort: 'xhigh',
  })
  for (const [model, level] of [['gemini-4-hydrogen', 'xhigh'], ['[次]gemini-3.8-flash', 'low'], ['gemini-helium', 'minimal']])
    expect((await body('gemini', model, level)).generationConfig.thinkingConfig).toEqual({
      includeThoughts: true, thinkingLevel: level.toUpperCase(),
    })
})

function fixture() {
  const row = { model_name: 'gpt-6.3-astra', supported_endpoint_types: ['openai'] }
  const routes = parsePricing({ group_refs: { full: '#1', basic: '#2', chat: '#3' }, auto_groups: ['full'], data: [
    { ...row, enable_groups: ['full'] }, { ...row, enable_groups: ['basic'], reasoning_levels: ['low', 'high'] },
    { ...row, enable_groups: ['chat'], api_style: 'chat' },
  ] }, defaultCurrency)
  const fetcher = vi.fn<typeof fetch>()
  const adapter = new GugaAdapter({
    key: async () => 'test', routes: async () => routes, cachedRoutes: () => routes,
    endpoint: () => 'https://example.invalid', disabled: () => [], meta: () => ({}),
    antiDegrade: () => false, attachments: () => undefined, fetcher,
  })
  return { adapter, fetcher, routes }
}

it('agrees across the selector, automatic route, model resolver and tool, respecting group and protocol', async () => {
  const { adapter, fetcher, routes } = fixture()
  const models = await adapter.listModels('guga')
  const expected = [five, five, ['low', 'high'], five.slice(0, 4)]
  expect(models.map(m => m.reasoning?.efforts.map(e => e.id))).toEqual(expected)
  expect(catalogPage(routes, { kind: 'chat' }).models?.map(row => row.chat?.reasoning)).toEqual(expected)
  for (const model of models) expect(await adapter.resolveModel('guga', model.id)).toEqual(model)
  await expect(adapter.stream(request(routes[2].id, 'max')).next()).rejects.toMatchObject({ code: 'UNSUPPORTED_REASONING_EFFORT' })
  expect(fetcher).not.toHaveBeenCalled()
})

it('preserves the selected effort and billing group on fallback, refusing an unsupported maximum', async () => {
  const { adapter, fetcher, routes } = fixture()
  fetcher.mockResolvedValueOnce(new Response(null, { status: 404 }))
  await expect(adapter.stream(request(routes[0].id, 'max')).next()).rejects.toThrow('无法使用 max')
  expect(fetcher).toHaveBeenCalledTimes(1)
  fetcher.mockResolvedValueOnce(new Response(null, { status: 405 })).mockResolvedValueOnce(new Response(
    'data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
    { headers: { 'content-type': 'text/event-stream' } }))
  for await (const _ of adapter.stream(request(routes[0].id, 'xhigh'))) { /* consume */ }
  const calls = fetcher.mock.calls.map(([url, init]) => {
    const payload = JSON.parse(String(init?.body))
    return [new URL(String(url)).pathname, new Headers(init?.headers).get('x-guga-group'),
      payload.reasoning?.effort ?? payload.reasoning_effort]
  })
  expect(calls).toEqual([['/v1/responses', '#1', 'max'], ['/v1/responses', '#1', 'xhigh'], ['/v1/chat/completions', '#1', 'xhigh']])
})
