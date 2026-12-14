import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client'

type ModelProviderGroup = ReturnType<ModelSelectInjected['directory']['getSnapshot']>['groups'][number]
type ModelCatalogModel = ModelProviderGroup['models'][number]
import { modelFamily, splitRoute } from '../protocol.ts'

export type Route = { provider: ModelProviderGroup; model: ModelCatalogModel }

const families: [RegExp, string][] = [
  [/^(?:gpt|chatgpt|codex|o[134])/, 'GPT'],
  [/^(?:claude|anthropic)/, 'Claude'],
  [/^(?:gemini|gemma)/, 'Gemini'],
  [/^deepseek/, 'DeepSeek'],
  [/^(?:qwen|qwq)/, 'Qwen'],
  [/^glm/, 'GLM'],
  [/^(?:kimi|moonshot)/, 'Kimi'],
  [/^grok/, 'Grok'],
  [/^minimax/, 'MiniMax'],
  [/^doubao/, 'Doubao'],
]

// Family labels are presentation only; the wire id, group and badge are not inferred.
export function seriesFor(name: string) {
  const family = modelFamily(name)
  return families.find(([pattern]) => pattern.test(family))?.[1] ?? '其他'
}

export function modelTree(routes: Route[]) {
  const tree = new Map<string, Map<string, Route[]>>()
  const ids = new Set<string>()
  for (const route of routes) {
    if (ids.has(route.model.id)) continue
    ids.add(route.model.id)
    const { model } = splitRoute(route.model.id)
    const name = seriesFor(model)
    let series = tree.get(name)
    if (!series) tree.set(name, series = new Map())
    const leaves = series.get(model)
    if (leaves) leaves.push(route)
    else series.set(model, [route])
  }
  return tree
}
