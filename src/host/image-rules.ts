import type { PricingRoute } from './pricing.ts'

export const imagePromptLimit = 8000
const standardSizes = { '1:1': '1024x1024', '3:2': '1536x1024', '2:3': '1024x1536' } as const
const commonRatios = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '4:5', '5:4', '21:9']

export function imageRules(route: PricingRoute) {
  if (!route.imageWire) return undefined
  const common = {
    tool: 'guga_generate_image', statusTool: 'guga_image_status', protocol: route.imageWire,
    count: 1, promptMaxCharacters: imagePromptLimit, input: 'text', funding: 'wallet',
    referenceImages: false, editing: false,
  } as const
  if (route.imageWire === 'novelai-image') {
    return { ...common, promptStyle: 'Comma-separated visual tags', negativePrompt: true,
      sizes: ['1K', '0.75K', '0.5K'], aspectRatios: ['1:1', '3:2', '2:3', '4:3', '3:4'], defaultSize: '1K' }
  }
  if (route.imageWire === 'gemini-image' && /^gemini-(?:3-pro|3\.1-flash)-image(?:-preview)?$/.test(route.model)) {
    const flash = route.model.startsWith('gemini-3.1-flash-')
    return { ...common, sizes: flash ? ['1K', '2K', '4K', '512'] : ['1K', '2K', '4K'],
      aspectRatios: flash ? [...commonRatios, '1:4', '4:1', '1:8', '8:1'] : commonRatios, defaultSize: '1K' }
  }
  if (route.model.startsWith('gpt-image-') && route.group === 'GPT-image2.5-0.12￥/张') {
    return { ...common, sizes: Object.values(standardSizes), aspectRatios: Object.keys(standardSizes),
      sizeByAspectRatio: standardSizes, defaultSize: standardSizes['1:1'] }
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
  if (options.negative_prompt !== undefined && (route.imageWire !== 'novelai-image' || options.negative_prompt.length > imagePromptLimit)) {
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
  return { size: options.size ?? ('defaultSize' in rules ? rules.defaultSize : undefined),
    ratio: options.aspect_ratio ?? (aspectRatios ? '1:1' : undefined) }
}

export function novelDimensions(size = '1K', ratio = '1:1') {
  const edge = size === '0.5K' ? 512 : size === '0.75K' ? 768 : 1024
  const [w, h] = ratio.split(':').map(Number) as [number, number]
  const step = 64
  const multiple = Math.floor(edge / Math.sqrt(w * h) / step) * step
  return [w * multiple, h * multiple]
}
