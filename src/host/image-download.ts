import { lookup } from 'node:dns/promises'
import { get } from 'node:https'
import { BlockList, isIP } from 'node:net'
import { GatewayError } from './gateway.ts'

export const maxImageBytes = 50 * 1024 * 1024

const blocked = new BlockList()
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked.addSubnet(address, bits, 'ipv4')
for (const [address, bits] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
] as const) blocked.addSubnet(address, bits, 'ipv6')
const publicIPv6 = new BlockList()
publicIPv6.addSubnet('2000::', 3, 'ipv6')

export function isPublicImageAddress(address: string) {
  const family = isIP(address)
  if (family === 4) return !blocked.check(address, 'ipv4')
  return family === 6 && publicIPv6.check(address, 'ipv6') && !blocked.check(address, 'ipv6')
}

export function imageURL(value: string) {
  if (!value || value.length > 8192) return undefined
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return undefined
    const host = url.hostname.replace(/^\[|\]$/g, '')
    if (isIP(host) ? !isPublicImageAddress(host) : !host.includes('.') || /\.(?:localhost|local|internal)\.?$/i.test(host)) {
      return undefined
    }
    return url
  } catch { return undefined }
}

export async function downloadImage(url: URL, signal: AbortSignal): Promise<Buffer> {
  for (let hop = 0; hop <= 3; hop++) {
    signal.throwIfAborted()
    const host = url.hostname.replace(/^\[|\]$/g, '')
    const addresses = await lookup(host, { all: true })
    const address = addresses.find(entry => isPublicImageAddress(entry.address))
    if (!address) throw new GatewayError(502, '咕嘎图片链接无法安全访问')
    signal.throwIfAborted()
    // Pin the connection to an already-validated address. TLS still verifies the CDN hostname.
    const response = await new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
      get(url, {
        agent: false, family: address.family, signal,
        lookup: (_host, _options, callback) => callback(null, address.address, address.family),
        headers: { accept: 'image/png,image/jpeg,image/webp,image/gif,application/octet-stream' },
      }, resolve).once('error', reject)
    })
    const { statusCode = 0, headers } = response
    if ([301, 302, 303, 307, 308].includes(statusCode) && headers.location) {
      response.destroy()
      const target = imageURL(new URL(headers.location, url).href)
      if (!target) throw new GatewayError(502, '咕嘎图片链接跳转到不支持的地址')
      url = target
      continue
    }
    if (statusCode !== 200 || Number(headers['content-length']) > maxImageBytes) {
      response.destroy()
      throw new GatewayError(502, '咕嘎图片下载失败或超过附件大小限制')
    }
    const chunks: Buffer[] = []
    let bytes = 0
    for await (const chunk of response) {
      bytes += chunk.length
      if (bytes > maxImageBytes) throw new GatewayError(502, '咕嘎图片超过附件大小限制')
      chunks.push(chunk)
    }
    return Buffer.concat(chunks, bytes)
  }
  throw new GatewayError(502, '咕嘎图片链接跳转次数过多')
}
