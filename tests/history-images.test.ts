import { expect, it, vi } from 'vitest'
import { prepare, serialize } from '../src/host/wire-request.ts'

const image = (attachmentId: string, bytes = 3 * 1024 * 1024) => ({
  type: 'image', attachment: { attachmentId, bytes, width: 2560, height: 1440, mediaType: 'image/png' },
})
it.each([
  ['gpt-6.3-astra', 3, 1280], ['gpt-6.3-astra', 1, 2048], ['claude-opus-4', 3, 2048],
] as const)('projects historical images for %s at %i MiB', async (model, size, width) => {
  const readImageRequest = vi.fn(async () => ({ data: new Uint8Array([1]), mediaType: 'image/png' }))
  const request = { model, messages: [
    { role: 'user', content: [image('old', size * 1024 * 1024), image('repeated')] },
    { role: 'user', content: [image('new'), image('repeated')] },
  ] } as unknown as Parameters<typeof prepare>[0]
  const options = await prepare(request, 'responses', { readImageRequest } as unknown as Parameters<typeof prepare>[2])
  expect(readImageRequest).toHaveBeenCalledTimes(3)
  expect(readImageRequest).toHaveBeenNthCalledWith(1, expect.anything(), {
    width, height: width * 9 / 16, maxBytes: width === 1280 ? 327680 : 2097152,
    maxImageBytes: width === 1280 ? 327680 : 2097152, imageTargetBytes: width === 1280 ? 327680 : 2097152,
  }, undefined)
  for (const i of [2, 3]) expect(readImageRequest).toHaveBeenNthCalledWith(i, expect.anything(),
    { width: 2048, height: 1152, maxBytes: 2097152, maxImageBytes: 2097152, imageTargetBytes: 2097152 }, undefined)
  expect(JSON.stringify(serialize('responses', options)).match(/input_image/g)).toHaveLength(4)
})
