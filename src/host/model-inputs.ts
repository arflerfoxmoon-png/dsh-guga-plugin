import { modelFamily, type Input, type ModelMeta } from '../protocol.ts'
import { object, strings } from './gateway.ts'

// Guga names may include the billing prefix, a provider path or an effort
// modifier. Normalize for capability lookup only, never for routing or billing.
export function inputModelId(name: string) {
  const id = modelFamily(name).trim().replace(/^\[次\]\s*/, '')
  if (id.startsWith('deepseek-')) {
    const base = id.replace(/(?:@effort:|-)(?:none|minimal|low|medium|high|xhigh|max)$/, '')
    if (/^deepseek-v4\.1-flash(?:-1214)?$/.test(base)) return 'deepseek-flash'
    return base
  }
  if (id.startsWith('gemini-')) return id.replace(/-ais$/, '').replace(/^gemini-4-helium$/, 'gemini-helium')
  return id
}

// Provider model listings, 2026-12-31. Keep similar text and multimodal IDs
// separate. scripts/check-catalog.mjs checks against the provider directories.
const imageModels = new Set([
  'deepseek-flash', 'deepseek-v4-flash', 'deepseek-v4-flash-vision-exp',
  'glm-5.3-flash', 'glm-5.3-flashx', 'glm-5.4', 'kimi-k3.1-pro', 'kimi-k3.2-flash',
  'minimax-m4', 'gemini-helium',
])
const textModels = new Set(['deepseek-v4-pro', 'deepseek-r1', 'deepseek-v3', 'deepseek-chat', 'deepseek-reasoner', 'glm-5.3'])

function modes(value: unknown): Input[] | undefined {
  const result = new Set<Input>()
  for (const raw of strings(value)) {
    const mode = raw.toLowerCase()
    if (mode === 'text' || mode === 'input_text') result.add('text')
    if (mode === 'image' || mode === 'input_image' || mode === 'image_url' || mode === 'vision') result.add('image')
  }
  return result.size ? [...result] : undefined
}

const modalities = (vision: boolean): Input[] => vision ? ['text', 'image'] : ['text']

function tagged(tags: string[]) {
  const labels = tags.map(tag => tag.trim().toLowerCase().replace(/[-_]+/g, ' '))
  if (labels.some(x => ['text only', 'no vision', '纯文本', '仅文本'].includes(x))) return modalities(false)
  if (labels.some(x => ['vision', 'image input', 'image understanding', '视觉', '识图', '图片输入', '图像理解'].includes(x)))
    return modalities(true)
}

export function readInputs(row: Record<string, unknown>) {
  const caps = object(row.capabilities)
  const architecture = object(row.architecture)
  // Empty, invalid and unrelated values aren't declarations of text-only input.
  for (const value of [row.input_modalities, row.inputModalities, object(row.modalities).input,
    architecture.input_modalities, caps.input_modalities, caps.inputModalities, caps.input, row.input]) {
    const input = modes(value)
    if (input) return input
  }
  for (const flag of [row.supports_image_input, row.supportsImageInput, row.supports_vision, row.supportsVision,
    caps.image_input, caps.imageInput, caps.vision]) {
    if (typeof flag === 'boolean') return modalities(flag)
  }
  return tagged(strings(row.capabilities))
}

type InputInfo = Pick<ModelMeta, 'input' | 'inputSource'>

export function resolveInputs(name: string, tags: string[], reported?: ModelMeta, configured?: ModelMeta,
  ui?: ModelMeta, cached?: Input[]): InputInfo {
  const override = modes(ui?.input) ?? modes(configured?.input)
  if (override) return { input: override, inputSource: 'override' }
  const input = modes(reported?.input)
  if (input) return { input, inputSource: reported?.inputSource ?? 'catalog' }
  const declared = tagged(tags)
  if (declared) return { input: declared, inputSource: 'tag' }
  if (cached?.length) return { input: cached, inputSource: 'cached' }
  const id = inputModelId(name)
  if (textModels.has(id)) return { input: modalities(false), inputSource: 'known' }
  if (imageModels.has(id) || /^(?:claude-|gpt-(?:[56]|4o|4\.1)|gemini-(?:1\.5|[234]))|(?:^|-)vl(?:-|$)/.test(id))
    return { input: modalities(true), inputSource: 'known' }
  // DSH treats an explicit ['text'] as a prohibition: it rejects new files and
  // removes historical images. Leave unknown routes unspecified instead.
  return { input: undefined, inputSource: undefined }
}
