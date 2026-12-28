import type { PricingRoute } from './pricing.ts'

export const imagePromptLimit = 8000
export const referenceMaxBytes = 2 * 1024 * 1024
const standardSizes = { '1:1': '1024x1024', '3:2': '1536x1024', '2:3': '1024x1536' } as const
const commonRatios = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '4:5', '5:4', '21:9']
const gptRatios = [...commonRatios.filter(ratio => ratio !== '21:9'), '21:9', '3:1', '1:3']

export function isKrea(model: string) {
  return /^krea-2-(?:turbo|medium|large)$/.test(model)
}

function gptHighResolution(route: PricingRoute) {
  return route.imageWire === 'openai-image' && route.model.startsWith('gpt-image-') && (/4k/i.test(route.group) || route.model.endsWith('-4k'))
}

function standardGPT(route: PricingRoute) {
  return route.group === 'GPT-Image-按次' && route.model.startsWith('gpt-image-') && !route.model.endsWith('-4k')
}

export function imageReferenceLimit(route: PricingRoute) {
  if (route.imageWire === 'novelai-image' || /^gemini-nano-banana-/.test(route.model) || isKrea(route.model)) return 1
  if (route.imageWire === 'openai-image' && /^gpt-image-2(?:\.[56]-(?:flare|sunburst))?(?:-4k)?$/.test(route.model)) return 10
  if ((route.imageWire === 'gemini-image' || route.imageWire === 'gemini-chat-image')
    && /^gemini-(?:3-pro|3\.1-flash)-image(?:-preview)?$/.test(route.model)) return 6
  return 0
}

export function imageRules(route: PricingRoute) {
  if (!route.imageWire) return undefined
  const maxReferences = imageReferenceLimit(route)
  const primary = route.imageWire === 'openai-image' ? '/v1/images/generations'
    : route.imageWire === 'gemini-image' ? '/v1beta/models/{model}:generateContent' : '/v1/chat/completions'
  const common = {
    tool: 'guga_generate_image', statusTool: 'guga_image_status', protocol: route.imageWire,
    ...(route.model === 'seedream-5.5' && { testing: true }),
    count: 1, promptMaxCharacters: imagePromptLimit, input: maxReferences ? ['text', 'image'] : ['text'], funding: 'wallet',
    referenceImages: maxReferences > 0, editing: maxReferences > 0, maxReferences,
    referenceTool: maxReferences ? 'guga_image_references' : undefined,
    endpoints: { generate: primary, edit: !maxReferences ? undefined : (route.imageWire === 'openai-image' || route.imageWire === 'novelai-image') ? '/v1/images/edits' : primary },
  } as const
  if (isKrea(route.model)) {
    return { ...common, sizes: ['1K'], defaultSize: '1K', defaultAspectRatio: '1:1',
      aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '4:5', '2.35:1'],
      referenceMode: 'One source image for editing. Use the site studio for style references or moodboards.' }
  }
  if (/^gemini-nano-banana-/.test(route.model)) {
    const high = route.model.endsWith('-8k')
    return { ...common, sizes: high ? ['8K'] : ['1K', '2K', '4K'], defaultSize: high ? '8K' : '1K', aspectRatios: commonRatios }
  }
  if (standardGPT(route)) {
    return { ...common, sizes: ['1K', '2K'], defaultSize: '1K', aspectRatios: gptRatios, defaultAspectRatio: '1:1' }
  }
  if (route.imageWire === 'novelai-image') {
    return { ...common, promptStyle: 'Comma-separated visual tags', negativePrompt: true,
      sizes: ['1K', '0.75K', '0.5K'], aspectRatios: ['1:1', '3:2', '2:3', '4:3', '3:4'], defaultSize: '1K' }
  }
  if ((route.imageWire === 'gemini-image' || route.imageWire === 'gemini-chat-image')
    && /^gemini-(?:3-pro|3\.1-flash)-image(?:-preview)?$/.test(route.model)) {
    const flash = route.model.startsWith('gemini-3.1-flash-')
    return { ...common, sizes: flash ? ['1K', '2K', '4K', '512'] : ['1K', '2K', '4K'],
      aspectRatios: flash ? [...commonRatios, '1:4', '4:1', '1:8', '8:1'] : commonRatios, defaultSize: '1K',
      ...(route.imageWire === 'gemini-chat-image' && { geometry: 'Requested; the compatible upstream may choose its own canvas.' }) }
  }
  if (route.model.startsWith('gpt-image-') && /^GPT-image(?:2\.5)?-0\.12[\uffe5\u00a5]\/\u5f20$/.test(route.group)) {
    return { ...common, sizes: Object.values(standardSizes), aspectRatios: Object.keys(standardSizes),
      sizeByAspectRatio: standardSizes, defaultSize: standardSizes['1:1'] }
  }
  if (gptHighResolution(route)) {
    return { ...common, sizes: route.model.endsWith('-4k') ? ['4K'] : ['4K', '2K', '1K', 'auto'], defaultSize: '4K',
      aspectRatios: gptRatios, defaultAspectRatio: '1:1' }
  }
  if (route.imageWire === 'openai-image' && /4k/i.test(route.group)) {
    return { ...common, sizes: ['4K'], defaultSize: '4K' }
  }
  return common
}

export type ImageOptions = { size?: string; aspect_ratio?: string; negative_prompt?: string }

export function imageSettings(route: PricingRoute, options: ImageOptions) {
  const rules = imageRules(route)!
  const sizes = 'sizes' in rules ? rules.sizes : undefined
  const aspectRatios = 'aspectRatios' in rules ? rules.aspectRatios : undefined
  if (options.size && !sizes?.includes(options.size)) throw new Error('该路由不支持所选尺寸，请查看 guga_catalog。')
  if (options.aspect_ratio && !aspectRatios?.includes(options.aspect_ratio)) {
    throw new Error('该路由不支持所选宽高比，请查看 guga_catalog。')
  }
  // Some tool clients fill every optional string, even on non-NovelAI routes.
  const negative = options.negative_prompt
  if (negative != null && (typeof negative !== 'string' ||
    (negative.trim() && (route.imageWire !== 'novelai-image' || negative.length > imagePromptLimit)))) {
    throw new Error('负面提示词仅支持 NovelAI，最多 8000 字符。')
  }
  if ('sizeByAspectRatio' in rules && rules.sizeByAspectRatio) {
    const ratio = options.aspect_ratio
      ?? Object.entries(standardSizes).find(([, size]) => size === options.size)?.[0]
      ?? '1:1'
    const size = standardSizes[ratio as keyof typeof standardSizes]
    if (options.size && size !== options.size) throw new Error('所选宽高比和尺寸不匹配，请查看 guga_catalog。')
    return { size, ratio, canvas: true }
  }
  if (gptHighResolution(route) || standardGPT(route)) {
    const target = options.size ?? (standardGPT(route) ? '1K' : '4K')
    const ratio = options.aspect_ratio ?? '1:1'
    const pixels = target === '4K' ? 3840 * 2160 : target === '2K' ? 2048 ** 2 : 1024 ** 2
    const size = dimensions(pixels, ratio, 16, 3840).join('x')
    return { size, ratio }
  }
  return { size: options.size ?? ('defaultSize' in rules ? rules.defaultSize : undefined),
    ratio: options.aspect_ratio ?? (aspectRatios ? '1:1' : undefined) }
}

export function novelDimensions(size = '1K', ratio = '1:1') {
  const edge = size === '0.5K' ? 512 : size === '0.75K' ? 768 : 1024
  return dimensions(edge ** 2, ratio, 64, 2048)
}

function dimensions(pixels: number, ratio: string, step: number, limit: number) {
  const [w, h] = ratio.split(':').map(Number) as [number, number]
  const divisor = gcd(w, h)
  const width = w / divisor
  const height = h / divisor
  const multiple = Math.floor(Math.min(Math.sqrt(pixels / (width * height)), limit / Math.max(width, height)) / step) * step
  return [width * multiple, height * multiple]
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a
}
