import { useEffect, useState } from 'react'
import type { Status } from '../protocol.ts'
import { refreshModels } from './refresh-models.ts'
import { GugaSection } from './GugaSection.tsx'

type Action = 'authorize' | 'cancel' | 'open' | 'logout' | 'checkUpdate' | 'installUpdate' | 'enableUpdates' | 'disableUpdates'

async function request(action?: Action): Promise<Status> {
  const response = await fetch('/guga/' + (action ?? 'status'), {
    method: action ? 'POST' : 'GET',
    credentials: 'same-origin',
    headers: { 'x-dsh-guga': '1', accept: 'application/json' },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message ?? '无法读取咕嘎连接状态。')
  return body
}

export function GugaConnection() {
  const [status, setStatus] = useState<Status>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [reload, setReload] = useState(0)
  const [notice, setNotice] = useState('')
  async function refresh() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await refreshModels()
      setNotice('模型目录已刷新。')
    } catch (error) {
      setError(error instanceof Error ? error.message : '刷新失败，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }
  const pending = status?.device

  useEffect(() => {
    if (busy || (status && !pending)) return
    let live = true
    let timer: ReturnType<typeof setTimeout>
    async function read() {
      try {
        const result = await request()
        if (live) {
          setStatus(result)
          setError('')
        }
      } catch (cause) {
        if (live) setError(cause instanceof Error ? cause.message : '连接状态读取失败。')
      } finally {
        if (live && pending) timer = setTimeout(read, 1200)
      }
    }
    void read()
    return () => { live = false; clearTimeout(timer) }
  }, [status?.connected, pending?.userCode, busy, reload])

  async function act(action: Action) {
    setBusy(true)
    setError('')
    setCopied(false)
    try {
      setNotice('')
      setStatus(await request(action))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      setError('无法自动复制，可右键复制下方链接。')
    }
  }

  if (!status) return error
    ? <div role="alert">{error} <button type="button" onClick={() => setReload(reload + 1)}>重试</button></div>
    : <p role="status">正在读取咕嘎连接状态…</p>

  return <GugaSection status={status} controls={<div className="guga-connection">
    {pending ? <>
      <p>在咕嘎网页登录并核对以下确认码。</p>
      <code className="guga-user-code">{pending.userCode}</code>
      <div className="guga-actions">
        <button type="button" className="guga-primary" disabled={busy} onClick={() => void act('open')}>打开系统浏览器</button>
        <button type="button" onClick={() => void copy(pending.url)}>{copied ? '已复制' : '复制链接'}</button>
        <button type="button" disabled={busy} onClick={() => void act('cancel')}>取消</button>
      </div>
      <a href={pending.url} target="_blank" rel="noreferrer">授权页链接</a>
      <small role="status">正在等待咕嘎站点确认…</small>
    </> : status.connected ? <>
      <p>已接入 DSH。在模型选择器中选择「咕嘎 API」下的模型与分组。</p>
      <div className="guga-actions">
      <button type="button" disabled={busy} onClick={() => void refresh()}>刷新模型目录</button>
      <button type="button" disabled={busy} onClick={() => void act('logout')}>断开连接</button>
    </div>
    {notice && <small role="status">{notice}</small>}
    </> : <>
      <p>使用咕嘎账号在站点网页完成设备授权。</p>
      <div><button type="button" className="guga-primary" disabled={busy} onClick={() => void act('authorize')}>连接咕嘎账号</button></div>
    </>}
    {status.update && !pending && <div>
      <div className="guga-actions">
        <label><input type="checkbox" checked={status.update.enabled} disabled={busy}
          onChange={e => void act(e.target.checked ? 'enableUpdates' : 'disableUpdates')}/> 自动更新</label>
        <small>v{status.update.current}</small>
        <button type="button" disabled={busy || !!status.update.installed} onClick={() => void act('checkUpdate')}>检查更新</button>
        {status.update.available && <button type="button" disabled={busy} onClick={() => void act('installUpdate')}>安装 v{status.update.available}</button>}
      </div>
      <small role="status">{status.update.message ?? '开启后将自动安装 GitHub 正式版，不会自动重启 DSH。'}</small>
    </div>}
    {(error || status.authError || status.accountError) && <p role="alert">{error || status.authError || status.accountError}</p>}
  </div>}/>
}
