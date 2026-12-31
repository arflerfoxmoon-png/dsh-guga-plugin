// A release check, never run on plugin startup. Uses no credentials or model requests.
import { readFile } from 'node:fs/promises'
import { BASE_URL } from '../src/protocol.ts'
import { modelCaps, readMeta, windowLabel } from '../src/host/model-caps.ts'
import { inputModelId } from '../src/host/model-inputs.ts'
import { parsePricing, defaultCurrency } from '../src/host/pricing.ts'

async function catalog(path, url) {
  if (path) return JSON.parse(await readFile(path, 'utf8'))
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw Error('Could not read the public catalog (HTTP ' + res.status + ')')
  return res.json()
}

// Read the whole public directory once. Only use the original vendor's entry:
// third-party endpoints of the same name can advertise different capabilities.
const [path, directory] = process.argv.slice(2)
const [body, vendors] = await Promise.all([
  catalog(path, new URL('/api/pricing', BASE_URL)),
  path && !directory ? undefined : catalog(directory, 'https://models.dev/api.json'),
])
const providers = new Map(Object.entries({
  deepseek: 'deepseek', claude: 'anthropic', gpt: 'openai', glm: 'zai',
  gemini: 'google', kimi: 'moonshotai', minimax: 'minimax',
}))
function providerModel(name) {
  const key = inputModelId(name)
  const provider = providers.get(key.split('-')[0])
  const models = vendors?.[provider]?.models ?? {}
  return Object.values(models).find(m => m.id?.toLowerCase() === key)
}
function providerEfforts(name, model) {
  const options = model?.reasoning_options ?? []
  const values = options.find(option => option.type === 'effort')?.values
  if (!Array.isArray(values)) return
  const toggle = options.some(option => option.type === 'toggle') && inputModelId(name).startsWith('deepseek-')
  return toggle ? ['none', ...values] : values
}
const data = Array.isArray(body) ? body : body.data
if (!Array.isArray(data) || !data.length) throw Error('Missing or empty model catalog')
// Public pricing has no user grants. Use synthetic references for the listed groups.
const groups = [...new Set(data.flatMap(row => row.enable_groups ?? []))]
const group_refs = Object.fromEntries(groups.map((name, i) => [name, i + 1]))
const routes = parsePricing({ group_refs, data }, defaultCurrency)
  .filter(r => !r.imageWire && !r.video)
if (!routes.length) throw Error('Missing all chat routes')
const checked = new Set()
const vision = new Set()
const adjustable = new Set()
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
  const offline = modelCaps(id, [])
  if (offline.contextWindow !== expected)
    failures.add(id + ': check the offline fallback')
  const inputs = route.meta.input
  if (vendors) {
    const declared = raw.input ?? (route.meta.inputSource === 'tag' ? inputs : undefined)
    const model = providerModel(id)
    const vendor = model?.modalities?.input
    const expectedInputs = declared ?? vendor
    if (!expectedInputs?.length) failures.add(id + ': missing provider modalities, review this model')
    else if (inputs?.includes('image') !== expectedInputs.includes('image'))
      failures.add(id + ': image support differs from the catalog')
    if (vendor && !declared && offline.input?.includes('image') !== vendor.includes('image'))
      failures.add(id + ': offline image capability differs from the provider')
    const efforts = providerEfforts(id, model)
    if (efforts && efforts.join() !== offline.reasoning?.join())
      failures.add(id + ': offline effort levels differ from provider ' + efforts.join('/'))
    if (!efforts && (offline.reasoning?.length || (model?.reasoning && raw.reasoning === undefined)))
      failures.add(id + ': review provider effort controls')
  }
  const levels = route.meta.reasoning ?? []
  if (levels.length) {
    adjustable.add(id)
    if (!levels.includes(route.meta.defaultReasoning)) failures.add(id + ': invalid default effort')
  }
  if (inputs?.includes('image')) vision.add(id)
  if (!checked.has(id)) console.log(id, windowLabel(route.meta), route.wire, inputs?.join('+') ?? 'unknown', levels.join('/') || 'default')
  checked.add(id)
}
for (const row of data) {
  if ((row.context_length || row.max_input_tokens) && !checked.has(row.model_name))
    failures.add(row.model_name + ': published capacity missing from chat catalog')
}
console.log(checked.size, 'chat models,', vision.size, 'image-capable,', adjustable.size, 'adjustable,', routes.length, 'routes,',
  vendors ? 'vendor directory checked,' : 'site snapshot only,', failures.size, 'discrepancies')
for (const failure of failures) console.error(failure)
if (failures.size) process.exitCode = 1
