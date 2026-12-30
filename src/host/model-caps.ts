import { modelFamily, type Input, type ModelMeta, type Wire } from '../protocol.ts'
import { object, strings } from './gateway.ts'

export function positiveInteger(value: unknown) {
  const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : undefined
}

function firstLimit(...values: unknown[]) {
  for (const value of values) {
    const n = positiveInteger(value)
    if (n !== undefined) return n
  }
}

export function readMeta(value: unknown): ModelMeta {
  const row = object(value)
  // The Guga discovery response uses context_length. Do not let an invalid
  // alias hide a valid field, or turn an output ceiling into a request default.
  const contextWindow = firstLimit(row.context_length, row.contextLength, row.context_window, row.contextWindow,
    row.max_context_length, row.maxContextLength, row.max_context_tokens, row.maxContextTokens)
  const maxInputTokens = firstLimit(row.max_input_tokens, row.maxInputTokens, row.input_token_limit, row.inputTokenLimit)
  const maxOutputTokens = firstLimit(row.max_output_tokens, row.maxOutputTokens, row.output_token_limit, row.outputTokenLimit)
  const maxTokens = firstLimit(row.maxTokens, row.max_tokens)
  const input = Array.isArray(row.input ?? row.input_modalities)
    ? [...new Set(strings(row.input ?? row.input_modalities).filter((x): x is Input => x === 'text' || x === 'image'))]
    : undefined
  const source = row.reasoning ?? row.reasoning_levels
  const reasoning = Array.isArray(source) || typeof source === 'string' ? [...new Set(strings(source)).values()] : undefined
  return {
    ...(contextWindow !== undefined && { contextWindow }),
    ...(maxInputTokens !== undefined && { maxInputTokens }),
    ...(maxOutputTokens !== undefined && { maxOutputTokens }),
    ...(maxTokens !== undefined && { maxTokens }),
    ...(input !== undefined && { input }),
    ...(reasoning !== undefined && { reasoning }),
  }
}

// Offline defaults for the published Guga catalog and the DSH DeepSeek
// aliases. No prefix match on future models with an unknown window.
const knownWindows = new Map<string, number>()
for (const [size, ids] of [
  [1_048_576, [
    'deepseek-flash', 'deepseek-v4-pro', 'deepseek-v4-flash', 'deepseek-v4.1-flash', 'deepseek-v4.1-flash-1214',
    'kimi-k3.1-pro', 'kimi-k3.2-flash', 'gemini-3.8-flash', 'gemini-4-neon', 'gemini-4-carbon',
    'gemini-4-argon', 'gemini-4-hydrogen', 'gemini-4-neon-ais', 'gemini-4-carbon-ais', 'gemini-4-helium-ais',
  ]],
  [1_000_000, ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'glm-5.3', 'glm-5.3-flash', 'glm-5.4', 'minimax-m4']],
  [1_050_000, ['gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6.1-sol', 'gpt-6.1-terra',
    'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.3-astra']],
] as const) {
  for (const id of ids) knownWindows.set(id, size)
}

function taggedWindow(tags: string[]) {
  // Match a whole capacity tag, never a price, description or output label.
  for (const tag of tags) {
    const match = /^(?:(?:context(?:[_ ](?:length|window))?|上下文)\s*[:=：]?\s*)?(\d{1,5}(?:\.\d{1,3})?)\s*([km])(?:\s*(?:context|上下文|tokens?))?$/i.exec(tag.trim())
    if (match && Number(match[1]) > 0) return Math.round(Number(match[1]) * (match[2].toLowerCase() === 'm' ? 1_000_000 : 1000))
  }
}

type WindowInfo = Required<Pick<ModelMeta, 'contextWindow' | 'contextSource'>>

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

export function windowLabel({ contextWindow, contextSource }: ModelMeta) {
  if (!contextWindow) return
  return (contextSource === 'estimate' ? '≈' : '') + compact.format(contextWindow).toLowerCase()
}

function resolveWindow(family: string, tags: string[], reported?: ModelMeta, configured?: ModelMeta,
  ui?: ModelMeta, cached?: number): WindowInfo {
  const override = firstLimit(ui?.contextWindow, configured?.contextWindow)
  if (override) return { contextWindow: override, contextSource: 'override' }
  const total = positiveInteger(reported?.contextWindow)
  if (total) return { contextWindow: total, contextSource: reported?.contextSource ?? 'catalog' }
  // DSH only exposes a combined window. Use an input-only limit conservatively
  // without guessing that the output capacity can be added to it.
  const input = positiveInteger(reported?.maxInputTokens)
  if (input) return { contextWindow: input, contextSource: 'input' }
  const saved = positiveInteger(cached)
  if (saved) return { contextWindow: saved, contextSource: 'cached' }
  const known = knownWindows.get(family.replace(/^\[次\]/, ''))
  if (known) return { contextWindow: known, contextSource: 'known' }
  const tagged = taggedWindow(tags)
  if (tagged) return { contextWindow: tagged, contextSource: 'tag' }
  // DSH compaction-basic throws TargetPressureConfigError without a capacity.
  // Mark legacy estimates explicitly and never save them as reported limits.
  const estimate = /^gemini-[34]/.test(family) ? 1_048_576
    : /^gpt-(?:6(?:\.\d+)?|5\.6)(?:-|$)/.test(family) ? 872_000 : 200_000
  return { contextWindow: estimate, contextSource: 'estimate' }
}

export function modelCaps(name: string, tags: string[], reported?: ModelMeta, configured?: ModelMeta, ui?: ModelMeta,
  cached?: number): ModelMeta & WindowInfo {
  const family = modelFamily(name)
  const tag = tags.join(' ').toLowerCase()
  const gemini = /^gemini-[34]/.test(family)
  const vision = /\bvision\b/.test(tag) || gemini || /^(claude-|gpt-[56]|gpt-4o)|-vl(?:-|$)/.test(family)
  const reasoning = /\breasoning\b/.test(tag) || gemini ||
    /^(claude-.*[45]|gpt-[56]|o[134]|deepseek-(r1|v4)|glm-5|qwen3)/.test(family)
  return {
    input: vision ? ['text', 'image'] : ['text'],
    reasoning: reasoning ? ['low', 'medium', 'high', 'max'] : [],
    ...reported, ...configured, ...ui,
    ...resolveWindow(family, tags, reported, configured, ui, cached),
  }
}

export function wireFor(model: string, declared?: unknown, supported?: unknown): Wire {
  const aliases: Record<string, Wire> = {
    chat: 'chat', openai: 'chat', 'chat-completions': 'chat',
    responses: 'responses', 'openai-response': 'responses', 'openai-responses': 'responses',
    anthropic: 'anthropic', claude: 'anthropic', messages: 'anthropic',
    gemini: 'gemini', genai: 'gemini',
  }
  if (typeof declared === 'string' && Object.hasOwn(aliases, declared.toLowerCase())) return aliases[declared.toLowerCase()]
  const family = modelFamily(model)
  const inferred = /^(claude|anthropic)/.test(family) ? 'anthropic'
    : /^(gemini|gemma)/.test(family) ? 'gemini'
    : /^(gpt-[56]|chatgpt|codex|o[134])/.test(family) ? 'responses' : 'chat'
  // GUGA labels modern GPT routes as generic OpenAI even when Responses is available.
  if (inferred === 'responses' && strings(supported).some(key => key.toLowerCase() === 'openai')) return 'responses'
  const offered = strings(supported).filter(key => Object.hasOwn(aliases, key)).map(key => aliases[key])
  return offered.length && !offered.includes(inferred) ? offered[0] : inferred
}
