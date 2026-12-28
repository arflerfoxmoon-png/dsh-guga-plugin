import { useEffect, useId, useState } from 'react'
import type { Status, UpdateState } from '../protocol.ts'
import { publishPrediction } from './prediction.tsx'
import { refreshModels } from './refresh-models.ts'
import { GugaSection } from './GugaSection.tsx'

type UpdateAction = 'checkUpdate' | 'installUpdate' | 'enableUpdates' | 'disableUpdates'
type Action = 'authorize' | 'cancel' | 'open' | 'logout' | 'enablePrediction' | 'disablePrediction' | UpdateAction
type Busy = Action | 'refresh' | 'wallet' | undefined

function validEndpoint(value: unknown) {
  if (typeof value !== 'string') return false
  try { return ['https:', 'http:'].includes(new URL(value).protocol) }
  catch { return false }
}

async function request(action?: Action): Promise<Status> {
  const response = await fetch('/guga/' + (action ?? 'status'), {
    method: action ? 'POST' : 'GET',
    credentials: 'same-origin', redirect: 'error',
    headers: { 'x-dsh-guga': '1', accept: 'application/json' },
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new Error(body?.message || '无法读取咕嘎连接状态。')
  // A host without the plugin routes may serve its SPA fallback with HTTP 200.
  if (typeof body?.connected !== 'boolean' || !validEndpoint(body.baseURL)) {
    throw new Error('未收到咕嘎插件的连接状态。请确认插件已启用并重启 DSH。')
  }
  if (typeof body.prediction === 'boolean') publishPrediction(body.prediction)
  return body
}

function UpdateControls({ update, busy, act }: {
  update: UpdateState; busy: Busy; act: (action: UpdateAction) => Promise<void>
}) {
  const hint = useId()
  const needsRestart = update.installed && update.installed !== update.current
  const version = <span className="guga-version">{needsRestart ? '运行中版本' : '当前版本'} <span className="guga-num">v{update.current}</span></span>
  if (update.supported === false) return <div className="guga-updates">
    {version}
    <small>此版本的 DSH 不支持插件内更新，请手动安装新版插件。</small>
  </div>
  const checking = busy === 'checkUpdate'
  const installing = busy === 'installUpdate'
  const enabled = busy === 'enableUpdates' || (busy !== 'disableUpdates' && update.enabled)
  const message = busy === 'enableUpdates' ? '正在开启自动更新并检查正式版…'
    : busy === 'disableUpdates' ? '正在关闭自动更新…'
    : checking ? '正在检查 GitHub 正式版…'
    : installing ? '正在安装 v' + update.available + '…' : update.message
  return <section className="guga-updates" aria-label="插件更新">
    <div className="guga-update-row">
      <label className="guga-switch">
        自动更新
        <input type="checkbox" role="switch" checked={enabled} disabled={!!busy} aria-describedby={hint}
          onChange={e => void act(e.target.checked ? 'enableUpdates' : 'disableUpdates')}/>
      </label>
      <small id={hint}>自动安装 GitHub 正式版，不会重启 DSH。</small>
      <div className="guga-update-actions">
        {version}
        {!update.installed && <button type="button" disabled={!!busy} onClick={() => void act('checkUpdate')}>
          {checking ? '检查中…' : '检查更新'}
        </button>}
      </div>
    </div>
    <div className="guga-update-result" role="status">
      {message && <span>{message}</span>}
      {update.available && !update.installed && <button type="button" className="guga-primary" disabled={!!busy}
        onClick={() => void act('installUpdate')}>{installing ? '安装中…' : '安装 v' + update.available}</button>}
    </div>
  </section>
}

export function GugaConnection() {
  const [status, setStatus] = useState<Status>()
  const [error, setError] = useState('')
  const [action, setAction] = useState<Busy>()
  const busy = !!action
  const predictionHint = useId()
  const [copied, setCopied] = useState(false)
  const [reload, setReload] = useState(0)
  const [notice, setNotice] = useState('')
  async function refresh() {
    setAction('refresh')
    setError('')
    setNotice('')
    try {
      await refreshModels()
      setNotice('模型目录已刷新。')
    } catch (error) {
      setError(error instanceof Error ? error.message : '刷新失败，请稍后重试。')
    } finally {
      setAction(undefined)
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

  async function act(action: Action | 'wallet') {
    setAction(action)
    setError('')
    setCopied(false)
    try {
      setNotice('')
      setStatus(await request(action === 'wallet' ? undefined : action))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作失败，请重试。')
    } finally {
      setAction(undefined)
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

  return <GugaSection status={status} refreshWallet={<button type="button" className="guga-refresh-wallet"
    disabled={busy} onClick={() => void act('wallet')}>
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M14 2v4h-4M2 14v-4h4M14 6A6.2 6.2 0 0 0 2 6M2 10a6.2 6.2 0 0 0 12 0"/>
    </svg>
    {action === 'wallet' ? '刷新中…' : '刷新余额'}
  </button>} controls={<div className="guga-connection">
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
      <div className="guga-actions guga-account-actions">
        <button type="button" disabled={busy} onClick={() => void refresh()}>
          {action === 'refresh' ? '刷新中…' : '刷新模型目录'}
        </button>
        <button type="button" className="guga-disconnect" disabled={busy} onClick={() => void act('logout')}>
          {action === 'logout' ? '正在断开…' : '断开连接'}
        </button>
      </div>
      <small role="status">{notice || '先刷新目录，再到「咕嘎 API」选择模型和分组。'}</small>
    </> : <>
      <p>使用咕嘎账号在站点网页完成设备授权。</p>
      <div><button type="button" className="guga-primary" disabled={busy} onClick={() => void act('authorize')}>连接咕嘎账号</button></div>
    </>}
    {status.authError && <p role="alert">{status.authError}</p>}
    {!pending && typeof status.prediction === 'boolean' && <section className="guga-updates" aria-label="预测输入">
      <div className="guga-update-row">
        <label className="guga-switch">
          AI 预测输入
          <input type="checkbox" role="switch" checked={status.prediction}
            disabled={busy} aria-describedby={predictionHint}
            onChange={e => void act(e.target.checked ? 'enablePrediction' : 'disablePrediction')}/>
        </label>
        <small id={predictionHint}>每轮回答后，使用当前对话模型额外请求一次，按模型计费。仅发送本轮问答的文字摘录。Tab 采用，Esc 忽略，不会自动发送。</small>
      </div>
    </section>}
    {status.update && !pending && <UpdateControls update={status.update} busy={action} act={act}/>}
    {error && <p role="alert">{error}</p>}
  </div>}/>
}
