import { expect, test } from 'vitest'
import { modelCaps } from '../src/host/model-caps.ts'

test('GPT extended windows respect route metadata and overrides', () => {
  for (const name of ['openai/GPT-6.3-astra', 'gpt-6.2-sol', 'gpt-6-astra', 'gpt-5.6-terra'])
    expect(modelCaps(name, []).contextWindow).toBe(872_000)
  expect(modelCaps('gpt-4o', []).contextWindow).toBe(200_000)
  const caps = (contextWindow: number) => ({ contextWindow })
  expect(modelCaps('gpt-6.3-astra', [], caps(272_000)).contextWindow).toBe(272_000)
  expect(modelCaps('gpt-6.3-astra', [], caps(272_000), caps(400_000), caps(500_000)).contextWindow).toBe(500_000)
})
