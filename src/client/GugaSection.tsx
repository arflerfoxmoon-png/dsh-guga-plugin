import type { CSSProperties, ReactNode } from 'react'
import { useTheme } from './theme.ts'
import { Heading, Metrics, PassStrip, valueMoney, valueNumber } from './components.tsx'
import type { Status } from '../protocol.ts'
import lightLogo from './assets/guga-logo-h-green.svg'
import darkLogo from './assets/guga-logo-h-green-dark.svg'
import terrain from './assets/terrain-full.svg'
import './guga.css'

export function AccountPanel({ status, controls }: { status: Status; controls?: ReactNode }) {
  const wallet = status.wallet
  return <section className="guga-panel guga-account">
    <Heading english="ACCOUNT & WALLET" title="账户与余额">
      <span className="guga-identity"><i className="guga-dot" data-active={status.connected}/>
        {wallet?.username ?? (status.connected ? '已连接' : '未连接')}
      </span>
    </Heading>
    {status.connected && <Metrics large items={[
      ['可用余额', valueMoney(wallet?.balance)], ['累计消耗', valueMoney(wallet?.used)],
      ['请求数', valueNumber(wallet?.requests)],
    ]}/>}
    {wallet?.packages?.map(pass => <PassStrip key={pass.id} pass={pass}/>)}
    {wallet?.subscriptions?.map(pass => <PassStrip key={'subscription-' + pass.id} pass={pass}/>)}
    {controls}
  </section>
}

export function GugaSection({ status, controls }: { status: Status; controls?: ReactNode }) {
  const theme = useTheme()
  return <main className="guga" data-guga-theme={theme} style={{ '--guga-terrain': `url("${terrain}")` } as CSSProperties}>
    <div className="guga-console">
      <header className="guga-docline">
        <div className="guga-brand"><img src={theme === 'dark' ? darkLogo : lightLogo} alt="咕嘎中转站"/></div>
        <small>{new URL(status.baseURL).host}</small>
      </header>
      {status.announcement && <details className="guga-notice"><summary>{status.announcement}</summary></details>}
      <AccountPanel status={status} controls={controls}/>
    </div>
  </main>
}
