import { expect, it } from 'vitest'
import { modelTree, type Route } from '../src/client/model-tree.ts'

it('groups families without collapsing distinct model IDs or duplicating the same route', () => {
  const route = (id: string): Route => ({
    provider: { id: 'guga', name: 'Guga', models: [] }, model: { id, name: id },
  })
  const a = route('A::org/deepseek-v4-pro')
  const b = route('B::org/deepseek-v4-pro')
  const c = route('Auto::deepseek-v4-pro')
  const other = route('misc::new-family')
  const tree = modelTree([a, b, a, c, other])
  expect(tree.get('DeepSeek')?.get('org/deepseek-v4-pro')).toEqual([a, b])
  expect(tree.get('DeepSeek')?.get('deepseek-v4-pro')).toEqual([c])
  expect(tree.get('其他')?.get('new-family')).toEqual([other])
})
