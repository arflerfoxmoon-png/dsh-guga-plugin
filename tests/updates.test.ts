import { createHash } from 'node:crypto'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { newer, Updates } from '../src/host/updates.ts'

const bytes = 'fixture'
const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex')
async function setup(hash = digest) {
  const dir = await mkdtemp(join(tmpdir(), 'guga-test-'))
  const installBundle = vi.fn(async (path: string, options: unknown) => {
    expect(await readFile(path,'utf8')).toBe(bytes)
    expect(options).toEqual({ expected: { name: 'dsh-guga-plugin', version: '0.3.10' } })
    return { application: 'restart-required', changed: true }
  })
  const fetcher = vi.fn<typeof fetch>(async url => String(url).endsWith('/latest')
    ? Response.json({ tag_name: 'v0.3.10', assets: [{ name: 'dsh-guga-plugin-0.3.10.tgz', size: bytes.length, digest: hash }] })
    : new Response(bytes))
  const make = () => new Updates(dir, '0.3.5', { installBundle }, fetcher)
  return { service: make(), make, fetcher, installBundle }
}

it('accepts only newer stable versions', () => {
  expect(newer('v0.3.10','0.3.9')).toBe(true)
  for (const tag of ['v0.3.9','v0.3.8','v0.4.0-beta','v1.0.0/evil','v01.0.0']) expect(newer(tag,'0.3.9')).toBe(false)
})

it('checks without installing, serializes installs and waits for restart', async () => {
  const { service, fetcher, installBundle } = await setup()
  expect((await service.snapshot()).enabled).toBe(false)
  await service.run('check')
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(installBundle).not.toHaveBeenCalled()
  await Promise.all([service.run('install'),service.run('install')])
  await service.run('install')
  expect(installBundle).toHaveBeenCalledTimes(1)
  expect(service.state.installed).toBe('0.3.10')
  expect(service.state.current).toBe('0.3.5')
  expect(service.state.message).toContain('重启 DSH')
})

it('reports the new running version after a live replacement', async () => {
  const { service, installBundle } = await setup()
  const stop = service.start()
  installBundle.mockImplementationOnce(async () => {
    stop()
    return { application: 'applied', changed: true }
  })
  await service.run('install')
  expect(await service.snapshot()).toMatchObject({
    current: '0.3.10', installed: '0.3.10', available: undefined, message: expect.stringContaining('已生效'),
  })
})

it('keeps the install action available after a download connection error', async () => {
  const { service, fetcher, installBundle } = await setup()
  fetcher.mockResolvedValueOnce(Response.json({
    tag_name: 'v0.3.10', assets: [{ name: 'dsh-guga-plugin-0.3.10.tgz', size: bytes.length, digest }],
  })).mockRejectedValueOnce(new Error('connection reset'))
  await service.run('install')
  expect(service.state).toMatchObject({ available: '0.3.10', message: expect.stringContaining('下载失败') })
  expect(installBundle).not.toHaveBeenCalled()
  await service.run('install')
  expect(installBundle).toHaveBeenCalledTimes(1)
})

it('remembers opt-in, refuses corrupted downloads and respects opt-out', async () => {
  const { service, make, installBundle } = await setup('sha256:' + '0'.repeat(64))
  await service.enable(true)
  expect((await make().snapshot()).enabled).toBe(true)
  expect(service.state.message).toContain('失败')
  expect(installBundle).not.toHaveBeenCalled()
  await service.enable(false)
  expect((await make().snapshot()).enabled).toBe(false)
})

it('installs automatically on opt-in', async () => {
  const { service, installBundle } = await setup()
  await service.enable(true)
  expect(installBundle).toHaveBeenCalledTimes(1)
})
