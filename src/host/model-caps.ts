import { modelFamily, type Input, type ModelMeta, type Wire } from '../protocol.ts'
import { numeric, object, strings } from './gateway.ts'

export function positiveInteger(value: unknown) {
  const n = numeric(value)
  return n !== undefined && Number.isSafeInteger(n) && n > 0 ? n : undefined
}

export function readMeta(value: unknown): ModelMeta {
  const row = object(value)
  const contextWindow = positiveInteger(row.contextWindow ?? row.context_window)
  const maxTokens = positiveInteger(row.maxTokens ?? row.max_tokens)
  const input = Array.isArray(row.input ?? row.input_modalities)
    ? [...new Set(strings(row.input ?? row.input_modalities).filter((x): x is Input => x === 'text' || x === 'image'))]
    : undefined
  const source = row.reasoning ?? row.reasoning_levels
  const reasoning = Array.isArray(source) || typeof source === 'string' ? [...new Set(strings(source)).values()] : undefined
  return {
    ...(contextWindow !== undefined && { contextWindow }),
    ...(maxTokens !== undefined && { maxTokens }),
    ...(input !== undefined && { input }),
    ...(reasoning !== undefined && { reasoning }),
  }
}

export function modelCaps(name: string, tags: string[], reported?: ModelMeta, configured?: ModelMeta, ui?: ModelMeta): ModelMeta {
  const family = modelFamily(name)
  const tag = tags.join(' ').toLowerCase()
  const gemini = /^gemini-[34]/.test(family)
  // Use the maximum window advertised by Codex for these model families.
  const extendedGpt = /^gpt-(?:6(?:\.\d+)?|5\.6)(?:-|$)/.test(family)
  const vision = /\bvision\b/.test(tag) || gemini || /^(claude-|gpt-[56]|gpt-4o)|-vl(?:-|$)/.test(family)
  const reasoning = /\breasoning\b/.test(tag) || gemini ||
    /^(claude-.*[45]|gpt-[56]|o[134]|deepseek-(r1|v4)|glm-5|qwen3)/.test(family)
  return {
    contextWindow: gemini || /\b1m\b/.test(tag) ? 1_048_576 : extendedGpt ? 872_000 : 200_000,
    input: vision ? ['text', 'image'] : ['text'],
    reasoning: reasoning ? ['low', 'medium', 'high', 'max'] : [],
    ...reported, ...configured, ...ui,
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
