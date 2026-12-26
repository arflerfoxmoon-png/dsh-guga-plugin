import type { ReactNode } from 'react'
import { money, number, type Pass } from '../protocol.ts'

export function Heading({ english, title, children }: { english: string; title: string; children?: ReactNode }) {
  return <div className="guga-heading">
    <div><div className="guga-eyebrow">// {english}</div><h2>{title}</h2></div>
    {children}
  </div>
}

export function Emblem({ size = 16 }: { size?: number }) {
  return <svg aria-hidden="true" viewBox="0 0 40 40" width={size} height={size}>
    <path fill="currentColor" fillRule="evenodd" d="M2 2h36v28l-8 8H2z M11 10h19v5H15v10h10v-4h-5v-4h10v10l-4 4H10V12z"/>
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
  const inactive = pass.status === 'stopped' ? '已停用' : pass.status === 'expired' ? '已过期' : undefined
  const ratio = pass.remaining !== undefined && pass.total !== undefined && pass.total > 0
    ? Math.min(100, Math.max(0, pass.remaining / pass.total * 100)) : undefined
  const format = !pass.meter || pass.meter === 'base_quota' ? money : number
  const unit = pass.meter === 'images' ? ' 标准张' : pass.meter === 'requests' ? ' 次' : ''
  return <div className="guga-pass" data-inactive={!!inactive}>
    <div className="guga-pass-info">
      <strong>{pass.name}</strong>
      {pass.expiry && <small>{pass.expiry} 到期</small>}
    </div>
    {inactive ? <small>{inactive}</small> : pass.remaining !== undefined ? <div className="guga-pass-balance">
      <span>剩余 <span className="guga-num">{format(pass.remaining)}{pass.total !== undefined && ' / ' + format(pass.total)}</span>{unit}</span>
      {ratio !== undefined && <progress value={ratio} max={100} aria-label={pass.name + '剩余额度'}/>}
    </div> : pass.total !== undefined && <small>总额 {format(pass.total)}{unit}</small>}
  </div>
}
