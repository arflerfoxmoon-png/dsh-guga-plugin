import type { ModelMeta, Wire } from '../protocol.ts'
import { array, object, str } from './gateway.ts'
import { inputModelId } from './model-inputs.ts'

// Fixed levels from the vendors' model directories. check:catalog compares
// these with the current directory in bulk. A reasoning flag alone is not
// evidence that a model supports any specific set of effort values.
const three = ['low', 'medium', 'high']
const four = [...three, 'xhigh']
const five = [...four, 'max']
const sparse = ['low', 'high', 'max']
const levels = new Map<string, readonly string[]>()
for (const [values, models] of [
  [five, [
    'gpt-6-astra', 'gpt-6.1-sol', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.3-astra',
    'kimi-k3.2-flash', 'minimax-m4', 'minimax-m4-highspeed',
    'claude-opus-4-7', 'claude-opus-4-8', 'claude-opus-5', 'claude-sonnet-5',
    'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-6', 'claude-sonnet-5-6',
  ]],
  [['none', ...five], ['gpt-5.6', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-6-sol', 'gpt-6-luna', 'gpt-6.1-terra']],
  [['none', ...four], ['gpt-5.2', 'gpt-5.3-codex', 'gpt-5.4', 'gpt-5.4-nano', 'gpt-5.4-mini', 'gpt-5.5']],
  [['medium', 'high', 'xhigh'], ['gpt-5.2-pro', 'gpt-5.4-pro', 'gpt-5.5-pro']],
  [['none', ...three], ['gpt-5.1']],
  [[...three, 'max'], ['claude-opus-4-6', 'claude-sonnet-4-6']],
  [sparse, ['glm-5.3', 'glm-5.3-flash', 'glm-5.3-flashx', 'glm-5.4', 'kimi-k3', 'kimi-k3.1-pro', 'kimi-k3.1-pro-highspeed']],
  [['none', ...sparse], ['deepseek-flash', 'deepseek-v4-pro', 'deepseek-v4-flash', 'deepseek-v4-flash-vision-exp']],
  [three, ['gemini-4-carbon', 'gemini-4-argon', 'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.1-pro-preview', 'claude-opus-4-5']],
  [four, ['gemini-4-hydrogen', 'gemini-4-neon']],
  [['minimal', ...four], ['gemini-helium']],
  [['minimal', ...three], ['gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3-flash-preview']],
] as const) {
  for (const model of models) levels.set(model, values)
}

const order = ['none', 'minimal', ...five]
function effortId(value: unknown) {
  const row = object(value)
  return str(row.id ?? row.reasoning_effort ?? row.effort ?? row.value ?? value).trim().toLowerCase()
}

export function effortList(value: unknown): string[] | undefined {
  const items = typeof value === 'string' ? value.split(/[,，]/) : array(value)
  if (Array.isArray(value) && !value.length) return []
  const ids = new Set(items.map(effortId))
  const result = order.filter(id => ids.has(id))
  return result.length ? result : undefined
}

type Reasoning = Pick<ModelMeta, 'reasoning' | 'defaultReasoning' | 'reasoningSource'>

export function readReasoning(row: Record<string, unknown>): Reasoning {
  const details = object(row.reasoning)
  const caps = object(row.capabilities)
  if (row.reasoning === false || row.supports_reasoning === false || caps.reasoning === false || details.supported === false)
    return { reasoning: [] }
  const options = array(row.reasoning_options).map(object)
  const option = options.find(item => item.type === 'effort')
  const preferred = effortId(row.default_reasoning_effort ?? row.defaultReasoningEffort ?? details.defaultEffort ??
    details.default_effort ?? option?.default)
  for (const source of [row.reasoning_efforts, row.supported_reasoning_efforts, row.reasoning_levels,
    row.reasoningEfforts, details.efforts, details.levels, caps.reasoning_efforts, option?.values, row.reasoning]) {
    const reasoning = effortList(source)
    if (!reasoning) continue
    if (source === option?.values && options.some(item => item.type === 'toggle') && reasoning.length &&
        inputModelId(str(row.model_name ?? row.model ?? row.id)).startsWith('deepseek-') && !reasoning.includes('none'))
      reasoning.unshift('none')
    return { reasoning, ...(reasoning.includes(preferred) && { defaultReasoning: preferred }) }
  }
  return {}
}

export function supportsEffort(model: string, wire: Wire, effort: string) {
  // GPT-6.3 Astra's maximum effort requires Responses. A chat fallback
  // cannot silently change the user's requested level.
  return !(wire === 'chat' && inputModelId(model) === 'gpt-6.3-astra' && effort === 'max')
}

export function resolveReasoning(model: string, wire: Wire, reported?: ModelMeta, configured?: ModelMeta,
  ui?: ModelMeta, cached?: ModelMeta): Reasoning {
  const override = effortList(ui?.reasoning) ?? effortList(configured?.reasoning)
  const declared = effortList(reported?.reasoning)
  const saved = effortList(cached?.reasoning)
  const known = levels.get(inputModelId(model))
  const reasoning = (override ?? declared ?? saved ?? known ?? []).filter(id => supportsEffort(model, wire, id))
  const reasoningSource = override ? 'override' : declared ? reported?.reasoningSource ?? 'catalog'
    : saved ? 'cached' : known ? 'known' : undefined
  const preferred = ui?.defaultReasoning ?? configured?.defaultReasoning ?? reported?.defaultReasoning ??
    (!declared ? cached?.defaultReasoning : undefined)
  const defaultReasoning = [preferred, 'medium', 'high', 'low'].find(id => id && reasoning.includes(id)) ?? reasoning[0]
  return { reasoning, reasoningSource, defaultReasoning }
}
