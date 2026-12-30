// A release check, never run on plugin startup. Uses no credentials or model requests.
import { readFile } from 'node:fs/promises'
import { BASE_URL } from '../src/protocol.ts'
import { modelCaps, readMeta, windowLabel } from '../src/host/model-caps.ts'
import { parsePricing, defaultCurrency } from '../src/host/pricing.ts'

async function catalog() {
  const path = process.argv[2]
  if (path) return JSON.parse(await readFile(path, 'utf8'))
  const res = await fetch(new URL('/api/pricing', BASE_URL), { signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw Error('Could not read the public catalog (HTTP ' + res.status + ')')
  return res.json()
}

const body = await catalog()
const data = Array.isArray(body) ? body : body.data
if (!Array.isArray(data) || !data.length) throw Error('Missing or empty model catalog')
// Public pricing has no user grants. Use synthetic references for the listed groups.
const groups = [...new Set(data.flatMap(row => row.enable_groups ?? []))]
const group_refs = Object.fromEntries(groups.map((name, i) => [name, i + 1]))
const routes = parsePricing({ group_refs, data }, defaultCurrency)
  .filter(r => !r.imageWire && !r.video)
if (!routes.length) throw Error('Missing all chat routes')
const checked = new Set()
const failures = new Set()
for (const route of routes) {
  const id = route.model
  const row = data.find(item => item.model_name === id && item.enable_groups?.some(g => g === route.group || g === 'all'))
  if (!row) throw Error('Unexpected route for ' + id)
  const raw = readMeta(row)
  const expected = raw.contextWindow ?? raw.maxInputTokens
  if (!expected) failures.add(id + ': no published context or input limit')
  if (route.meta.contextWindow !== expected || route.meta.maxOutputTokens !== raw.maxOutputTokens)
    failures.add(id + ': incorrect route capacity')
  if (modelCaps(id, []).contextWindow !== expected)
    failures.add(id + ': check the offline fallback')
  if (!checked.has(id)) console.log(id, windowLabel(route.meta), route.meta.contextSource)
  checked.add(id)
}
for (const row of data) {
  if ((row.context_length || row.max_input_tokens) && !checked.has(row.model_name))
    failures.add(row.model_name + ': published capacity missing from chat catalog')
}
console.log(checked.size, 'chat models,', routes.length, 'routes,', failures.size, 'discrepancies')
for (const failure of failures) console.error(failure)
if (failures.size) process.exitCode = 1
