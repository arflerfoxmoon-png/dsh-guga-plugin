import type { ReactNode } from 'react'
import { money, number, type Pass } from '../protocol.ts'

export function Heading({ english, title, children }: { english: string; title: string; children?: ReactNode }) {
  return <div className="guga-heading">
    <div><div className="guga-eyebrow">// {english}</div><h2>{title}</h2></div>
    {children}
  </div>
}

export function Emblem() {
  return <svg aria-hidden="true" viewBox="0 0 40 40" width="40" height="40">
    <path fill="currentColor" d="M0 0h40v31l-9 9H0z"/>
    <path fill="var(--guga-ink-invert)" d="M11 10h19v5H15v10h10v-4h-5v-4h10v10l-4 4H10V12z"/>
  </svg>
}

export function Metrics({ items, large = false }: { items: [string, string][]; large?: boolean }) {
  return <dl className={large ? 'guga-metrics guga-metrics-large' : 'guga-metrics'}>
    {items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="guga-num">{value}</dd></div>)}
  </dl>
}

export const valueMoney = (value?: number) => value === undefined ? '—' : money(value)
export const valueNumber = (value?: number) => value === undefined ? '—' : number(value)

export function PassStrip({ pass }: { pass: Pass }) {
  const ratio = pass.remaining !== undefined && pass.total
    ? Math.min(100, Math.max(0, pass.remaining / pass.total * 100)) : undefined
  return <div className="guga-pass">
    <div><strong>{pass.name}</strong>{pass.expiry && <small>到期 {pass.expiry}</small>}</div>
    <div>
      <span className="guga-num">{valueMoney(pass.remaining)} / {valueMoney(pass.total)}</span>
      {ratio !== undefined && <progress value={ratio} max={100} aria-label={pass.name + '剩余额度'}/>}
    </div>
  </div>
}
