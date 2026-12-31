import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { PROVIDER } from '../protocol.ts'
import { imageRules } from './image-rules.ts'
import { windowLabel } from './model-caps.ts'
import type { PricingRoute } from './pricing.ts'

type Search = { group?: string; model?: string; kind?: 'chat' | 'image' | 'video'; offset?: number }
const pageSize = 20

export function catalogPage(routes: readonly PricingRoute[], search: Search) {
  const { group, model, kind } = search
  const available = kind ? routes.filter(route => (route.video ? 'video' : route.imageWire ? 'image' : 'chat') === kind) : routes
  const offset = Math.max(0, Math.trunc(search.offset ?? 0))
  if (!group && !model && !kind) {
    const groups = new Map<string, { group: string; ratio?: number; models: number; imageModels: number }>()
    for (const route of available) {
      const row = groups.get(route.group) ?? { group: route.group, ratio: route.ratio, models: 0, imageModels: 0 }
      row.models++
      if (route.imageWire) row.imageModels++
      groups.set(route.group, row)
    }
    const entries = [...groups.values()]
    return {
      provider: PROVIDER, total: entries.length, groups: entries.slice(offset, offset + pageSize),
      nextOffset: offset + pageSize < entries.length ? offset + pageSize : undefined,
    }
  }
  const groupWords = group?.toLowerCase().trim() ?? ''
  const modelWords = model?.toLowerCase().trim() ?? ''
  const matches = available.filter(route => route.group.toLowerCase().includes(groupWords)
    && route.model.toLowerCase().includes(modelWords))
  return {
    provider: PROVIDER, total: matches.length, nextOffset: offset + pageSize < matches.length ? offset + pageSize : undefined,
    models: matches.slice(offset, offset + pageSize).map(route => ({
      id: route.id, name: route.model, group: route.group, kind: route.video ? 'video' : route.imageWire ? 'image' : 'chat',
      groupRatio: route.ratio, pricing: route.pricing, advertisedRate: route.badge,
      groupDescription: route.description || undefined,
      image: imageRules(route),
      video: route.video ? { tool: 'guga_generate_video', statusTool: 'guga_video_status', referenceTool: 'guga_image_references',
        requiredImages: 1, minSeconds: 4, maxSeconds: 15, resolutions: ['480P', '768P'], endpoint: '/v1/videos' } : undefined,
      chat: route.video || route.imageWire ? undefined : {
        protocol: route.wire, inputs: route.meta.input, inputSource: route.meta.inputSource,
        contextWindow: route.meta.contextWindow,
        contextLabel: windowLabel(route.meta), contextSource: route.meta.contextSource,
        maxInputTokens: route.meta.maxInputTokens, maxOutputTokens: route.meta.maxOutputTokens ?? route.meta.maxTokens,
        reasoning: route.meta.reasoning,
        defaultReasoning: route.meta.defaultReasoning, reasoningSource: route.meta.reasoningSource,
        delegation: 'Use list_subagent_models to verify this exact Guga route is allowed before delegating.',
      },
    })),
  }
}

export function registerCatalogTool(ctx: Context, catalog: () => Promise<PricingRoute[]>, track: (dispose: () => void) => void) {
  track(ctx.tools.register(defineTool({
    name: 'guga_catalog',
    description: 'Read the connected Guga account’s available chat, video and image models, groups and pricing. Omit filters for a '
      + 'group overview. Filter by group or model to get exact model IDs and pricing. Auto and dynamic prices '
      + 'depend on the final route or billing conditions. For delegation, first check list_subagent_models, then '
      + 'give the native subagent tool provider="guga" and the exact allowed model ID. For image creation, use '
      + 'kind="image", use only the options in the selected route’s image rules, submit once with guga_generate_image, '
      + 'then use guga_image_status for the result or usage receipt. Select a different price group only with user approval.',
    parameters: {
      group: { type: 'string', description: 'Group name or substring, e.g. 0.08 or 福利.' },
      model: { type: 'string', description: 'Model name or substring, e.g. deepseek.' },
      kind: { type: 'string', enum: ['chat', 'image', 'video'], description: 'Filter by chat, video or image generation models.' },
      offset: { type: 'number', description: 'Next offset from the preceding response. Defaults to 0.' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    isConcurrencySafe: () => true,
    async execute(input, { signal }) {
      signal.throwIfAborted()
      const routes = await catalog()
      signal.throwIfAborted()
      return JSON.stringify(catalogPage(routes, input))
    },
  })))
}
