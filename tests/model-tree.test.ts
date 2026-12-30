import { expect, it } from 'vitest'
import { categoriesFor, indexRoutes, matchingModels, routeTitle } from '../src/client/model-tree.ts'
import type { ModelUsage } from '../src/protocol.ts'

function group(id: string, ...ids: string[]) {
  return { id, name: id, models: ids.map(id => ({ id, name: id })) }
}

it('shows one shared Guga capacity per model, keeping mixed routes and third-party badges intact', () => {
  const route = (id: string, text: string) => ({ id, name: id, badge: { text, tone: 'neutral' as const } })
  const routes = indexRoutes([
    { id: 'guga', name: 'Guga', models: [
      route('a::one', '0.8x · 1m'), route('b::one', '1m'),
      route('a::two', 'Auto · ≈200k'), route('b::two', '1.2m'),
    ] },
    { id: 'custom', name: 'Custom', models: [route('one', 'custom · 1m')] },
  ])
  const { sections } = matchingModels(routes, '')
  expect(sections.map(s => s.capacity)).toEqual(['1m', undefined, undefined])
  expect(sections[0].rows.map(row => row.rate)).toEqual(['0.8x', ''])
  expect(sections[1].rows.map(row => row.badge)).toEqual(['Auto · ≈200k', '1.2m'])
  expect(sections[2].rows[0].rate).toBe('custom · 1m')
  expect(matchingModels(routes, '200k').sections[0].capacity).toBe('≈200k')
})

it('groups families without collapsing distinct model IDs or duplicating the same route', () => {
  const routes = indexRoutes([group('guga', 'A::org/deepseek-v4-pro', 'misc::new-family', 'B::org/deepseek-v4-pro',
    'A::org/deepseek-v4-pro', 'Auto::deepseek-v4-pro')])
  const { sections, counts } = matchingModels(routes, '')
  expect(sections.map(s => s.name)).toEqual(['org/deepseek-v4-pro', 'new-family', 'deepseek-v4-pro'])
  expect(sections[0].rows.map(r => r.label)).toEqual(['A', 'B'])
  expect(sections.map(s => s.series)).toEqual(['DeepSeek', '其他', 'DeepSeek'])
  expect(counts).toEqual({ guga: 3, official: 0, custom: 0 })
})

it('reads the rate and window from a legacy Guga description only when the host dropped the badge', () => {
  const description = '咕嘎 API · 0.08x · 1.2m\n分组说明'
  const model = { id: 'fast::model', name: 'model', description }
  const routes = indexRoutes([
    { id: 'guga', name: 'Guga', models: [model, {
      ...model, id: 'fast::other', badge: { text: '0.2x · 1m', tone: 'neutral' },
    }] },
    { id: 'custom', name: 'Custom', models: [model] },
  ])
  expect(routes.map(r => r.capacity)).toEqual(['1.2m', '1m', undefined])
  expect(routes.map(r => r.rate)).toEqual(['0.08x', '0.2x', ''])
})

it('ranks models by total usage and promotes exact choices before group popularity', () => {
  const routes = indexRoutes([group('guga', 'A::gpt-4o', 'A::deepseek-v4-pro', 'B::deepseek-v4-pro',
    'A::deepseek-v4-flash', 'B::deepseek-v4-flash', 'B::claude-sonnet')])
  const usage: ModelUsage = [['guga', 'A::gpt-4o', 6], ['guga', 'A::deepseek-v4-pro', 3],
    ['guga', 'B::deepseek-v4-pro', 4], ['guga', 'B::claude-sonnet', 6]]
  const { sections } = matchingModels(routes, '', usage)
  expect(sections.map(s => s.name)).toEqual(['deepseek-v4-pro', 'gpt-4o', 'claude-sonnet', 'deepseek-v4-flash'])
  expect(sections[0].rows.map(r => r.label)).toEqual(['B', 'A'])
  expect(sections.at(-1)?.rows.map(r => r.label)).toEqual(['B', 'A'])
  expect(matchingModels(routes, 'A::deepseek', usage).sections[0].uses).toBe(7)
  expect(matchingModels(routes, '').sections[0].name).toBe('gpt-4o')
})

it('prioritizes a frequently used family even when spread across multiple models', () => {
  const routes = indexRoutes([group('guga', 'A::gpt-4o', 'A::qwen3', 'B::qwen-plus')])
  const { sections } = matchingModels(routes, '', [['guga', 'A::gpt-4o', 5], ['guga', 'A::qwen3', 4], ['guga', 'B::qwen-plus', 4]])
  expect(categoriesFor(sections)).toEqual([['Qwen', { uses: 8, count: 2 }], ['GPT', { uses: 5, count: 1 }]])
})

it('keeps official, relay and custom routes distinct even when names and model IDs match', () => {
  const routes = indexRoutes([group('deepseek-official', 'deepseek-pro'), group('guga', '福利::deepseek-pro'),
    group('custom-a', 'deepseek-pro'), group('custom-b', 'deepseek-pro'), group('deepseek-account', 'deepseek-pro')])
  const usage: ModelUsage = [['custom-b', 'deepseek-pro', 4], ['deepseek-account', 'deepseek-pro', 2]]
  const { sections, counts } = matchingModels(routes, 'deepseek', usage)
  expect(counts).toEqual({ official: 1, custom: 1, guga: 1 })
  expect(sections.map(s => s.source)).toEqual(['custom', 'official', 'guga'])
  expect(sections[0].rows.map(r => r.label)).toEqual(['custom-b', 'custom-a'])
  expect(sections[1].rows.map(r => r.label)).toEqual(['deepseek-account', 'deepseek-official'])
  expect(sections[0].rows[0].id).not.toBe(sections[0].rows[1].id)
  expect(routeTitle(sections[0].rows[0])).toBe('deepseek-pro')
  expect(routeTitle(sections[2].rows[0])).toBe('deepseek-pro · 福利')
  expect(matchingModels(routes, '自定义').counts).toEqual({ official: 0, custom: 1, guga: 0 })
})

it('searches multiple words, pricing badges, provider and group with normalized spelling', () => {
  const routes = indexRoutes([{ id: 'guga', name: 'Guga', models: [
    { id: '福利::org/deepseek-v4-pro', name: 'DeepSeek', badge: { text: '0.08x', tone: 'neutral' } },
    { id: '破甲::org/deepseek-v4-pro', name: 'DeepSeek', badge: { text: '0.8x', tone: 'neutral' } },
  ] }])
  expect(matchingModels(routes, ' ＰＲＯ  0.08× 福利  ').sections[0].rows.map(r => r.label)).toEqual(['福利'])
  expect(matchingModels(routes, '福利 0.8x').sections).toEqual([])
  expect(matchingModels(routes, '  ').sections[0].rows).toHaveLength(2)
})
