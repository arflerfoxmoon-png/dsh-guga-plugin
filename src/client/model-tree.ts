import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import { DISPLAY_NAME, modelFamily, PROVIDER, splitRoute, type ModelUsage } from '../protocol.ts'

type ModelProviderGroup = ReturnType<ModelSelectInjected['directory']['getSnapshot']>['groups'][number]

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

export type Source = 'guga' | 'official' | 'custom'
export const sources: Record<Source, string> = { guga: DISPLAY_NAME, official: '官方 API', custom: '自定义 API' }

export function sourceOf(id: string): Source {
  if (id === PROVIDER) return 'guga'
  return ['deepseek', 'deepseek-account', 'deepseek-official', 'deepseek-api-key', 'deepseek-api'].includes(id)
    ? 'official' : 'custom'
}

function normalize(value: string) {
  return value.normalize('NFKC').toLowerCase().replaceAll('×', 'x')
}

function groupKey(provider: string, model: string) {
  return provider === PROVIDER ? 'guga:' + splitRoute(model).group : 'provider:' + provider
}

export function indexRoutes(groups: readonly ModelProviderGroup[], resolveText?: ModelSelectInjected['resolveText']) {
  return groups.flatMap(provider => {
    const source = sourceOf(provider.id)
    return provider.models.map(model => {
      const prefix = DISPLAY_NAME + ' · '
      const text = model.badge?.text ?? (source === 'guga' && model.description?.startsWith(prefix)
        ? model.description.slice(prefix.length).split('\n', 1)[0] : undefined)
      const badge = typeof text === 'string' ? text : text && resolveText ? resolveText(text) : ''
      // DSH forwards the provider's badge, but not its numeric context metadata.
      // Split our own display label only. Never use it for requests or ranking.
      const capacity = source === 'guga' ? /(?:^| · )(≈?\d+(?:\.\d+)?[kmbt]?)$/.exec(badge)?.[1] : undefined
      const rate = capacity ? badge.slice(0, -capacity.length).replace(/ · $/, '') : badge
      const parts = source === 'guga' ? splitRoute(model.id) : undefined
      const name = parts?.model ?? (model.name || model.id)
      const group = parts?.group ?? provider.name
      const series = seriesFor(parts?.model ?? model.id)
      const label = group || '默认分组'
      const title = name + ' · ' + label
      const search = normalize([sources[source], provider.name, model.id, title, series, badge].join(' '))
      const id = JSON.stringify([provider.id, model.id])
      const section = JSON.stringify([source, parts?.model ?? model.id])
      return { id, section, group: groupKey(provider.id, model.id), provider, model, badge, capacity, rate, name, label, series, source, search, title }
    })
  })
}

export type Choice = ReturnType<typeof indexRoutes>[number]

export function routeTitle(row: Choice) {
  return row.source === 'guga' ? row.title : row.name
}

type Section = {
  key: string; name: string; source: Source; series: string; rows: Choice[]; uses: number; capacity?: string
}

function add(map: Map<string, number>, id: string, count: number) {
  map.set(id, (map.get(id) ?? 0) + count)
}

// Never compare display labels for identity. Provider-local IDs and group-qualified
// model IDs stay intact even when two providers use the same name.
export function matchingModels(routes: Choice[], query: string, usage: ModelUsage = []) {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  const byRoute = new Map<string, number>()
  const byGroup = new Map<string, number>()
  for (const [provider, model, count] of usage) {
    byRoute.set(JSON.stringify([provider, model]), count)
    add(byGroup, groupKey(provider, model), count)
  }
  const sections = new Map<string, Section>()
  const seen = new Set<string>()
  const counts = { guga: 0, official: 0, custom: 0 }
  const routeUses = (row: Choice) => byRoute.get(row.id) ?? 0
  const groupUses = (row: Choice) => byGroup.get(row.group) ?? 0
  for (const row of routes) {
    const { id, section: key, name, series, source } = row
    if (seen.has(id)) continue
    seen.add(id)
    let section = sections.get(key)
    if (!section) {
      section = { key, source, series, name, rows: [], uses: 0 }
      sections.set(key, section)
    }
    section.uses += routeUses(row)
    if (words.every(word => row.search.includes(word))) section.rows.push(row)
  }
  const matches = [...sections.values()].filter(section => section.rows.length)
  for (const section of matches) {
    counts[section.source]++
    const capacity = section.rows[0].capacity
    if (capacity && section.rows.every(row => row.capacity === capacity)) section.capacity = capacity
    section.rows.sort((a, b) => routeUses(b) - routeUses(a) || groupUses(b) - groupUses(a))
  }
  // Stable sorting preserves the catalog order for new users and equal scores.
  return { sections: matches.sort((a, b) => b.uses - a.uses), counts }
}

export function categoriesFor(sections: Section[]) {
  const categories = new Map<string, { count: number; uses: number }>()
  for (const { series, uses } of sections) {
    const entry = categories.get(series) ?? { count: 0, uses: 0 }
    entry.count++
    entry.uses += uses
    categories.set(series, entry)
  }
  return [...categories].sort(([, a], [, b]) => b.uses - a.uses)
}
