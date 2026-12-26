import type { CSSProperties, ReactNode } from 'react'
import { useTheme } from './theme.ts'
import { Heading, Metrics, PassStrip, valueMoney, valueNumber } from './components.tsx'
import type { Status } from '../protocol.ts'
import lightLogo from './assets/guga-logo-h-green.svg'
import darkLogo from './assets/guga-logo-h-green-dark.svg'
import terrain from './assets/terrain-full.svg'
import './guga.css'

type PanelProps = { status: Status; controls?: ReactNode; refreshWallet?: ReactNode }

function walletTime(timestamp: number) {
  const time = new Date(timestamp)
  return time.toLocaleString('zh-CN', {
    ...(time.toDateString() !== new Date().toDateString() && { month: 'numeric', day: 'numeric' }),
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  })
}

export function AccountPanel({ status, controls, refreshWallet }: PanelProps) {
  const wallet = status.wallet
  const metrics: [string, string][] = []
  if (wallet?.balance !== undefined) metrics.push(['可用余额', valueMoney(wallet.balance)])
  if (wallet?.used !== undefined) metrics.push(['累计消耗', valueMoney(wallet.used)])
  if (wallet?.requests !== undefined) metrics.push(['请求数', valueNumber(wallet.requests)])
  const stamp = wallet?.updatedAt && walletTime(wallet.updatedAt)
  const source = wallet?.source === 'authorization' ? '授权时的数据'
    : wallet?.source === 'usage' ? '账户摘要' : '上次更新'
  return <section className="guga-panel guga-account">
    <Heading english="ACCOUNT & WALLET" title="账户与余额">
      <span className="guga-identity"><i className="guga-dot" data-active={status.connected && !status.accountError}/>
        {wallet?.username ?? (!status.connected ? '未连接' : status.accountError ? '未同步' : '已连接')}
      </span>
    </Heading>
    {status.connected && metrics.length > 0 && <Metrics large items={metrics}/>}
    {status.connected && <div className="guga-wallet-status">
      <div>
        {status.accountError && <p role="alert">{status.accountError}</p>}
        {stamp && <small role="status">{source} · {stamp}</small>}
      </div>
      {refreshWallet}
    </div>}
    {wallet?.packages?.map(pass => <PassStrip key={pass.id} pass={pass}/>)}
    {wallet?.subscriptions?.map(pass => <PassStrip key={'subscription-' + pass.id} pass={pass}/>)}
    {controls}
  </section>
}

export function GugaSection({ status, controls, refreshWallet }: PanelProps) {
  const theme = useTheme()
  return <main className="guga" data-guga-theme={theme} style={{ '--guga-terrain': `url("${terrain}")` } as CSSProperties}>
    <div className="guga-console">
      <header className="guga-docline">
        <div className="guga-brand"><img src={theme === 'dark' ? darkLogo : lightLogo} alt="咕嘎中转站"/></div>
        <small>{new URL(status.baseURL).host}</small>
      </header>
      {status.announcement && <details className="guga-notice"><summary>{status.announcement}</summary></details>}
      <AccountPanel status={status} controls={controls} refreshWallet={refreshWallet}/>
    </div>
  </main>
}
