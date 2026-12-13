import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import type { ModelCatalogModel, ModelProviderGroup, ModelSelection } from '@deepseek-ai/dsh-api-session-controller/types'
import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import { DISPLAY_NAME, PROVIDER, splitRoute } from '../protocol.ts'
import './guga.css'

type Source = 'official' | 'guga' | 'custom'
type Path = { source: Source; group?: string }
type Route = { provider: ModelProviderGroup; model: ModelCatalogModel }
type PickerProps = Pick<ModelSelectInjected, 'load' | 'select'> & {
  locked: boolean
  available: boolean
  directory: Pick<ModelSelectInjected['directory'], 'getSnapshot' | 'subscribe'>
}

const sources: { id: Source; name: string }[] = [
  { id: 'official', name: '官方 API' }, { id: 'guga', name: DISPLAY_NAME }, { id: 'custom', name: '自定义 API' },
]

function sourceOf(id: string): Source {
  if (id === PROVIDER) return 'guga'
  return ['deepseek', 'deepseek-account', 'deepseek-official', 'deepseek-api-key', 'deepseek-api'].includes(id) ? 'official' : 'custom'
}

const groupOf = (route: Route) => route.provider.id === PROVIDER
  ? splitRoute(route.model.id).group : route.provider.id
const modelName = (route: Route) => route.provider.id === PROVIDER ? splitRoute(route.model.id).model : route.model.name
const showBadge = (model: ModelCatalogModel) => typeof model.badge?.text === 'string' ? model.badge.text : ''

function routeTitle(route: Route) {
  return route.provider.id === PROVIDER ? modelName(route) + ' · ' + groupOf(route) : route.model.name
}

export function ModelMenu({ locked, available, directory, load, select }: PickerProps) {
  const state = useSyncExternalStore(fn => directory.subscribe(fn), () => directory.getSnapshot())
  const [open, setOpen] = useState(false)
  const [path, setPath] = useState<Path>()
  const [query, setQuery] = useState('')
  const [effort, setEffort] = useState(false)
  const [error, setError] = useState('')
  const [position, setPosition] = useState({ left: 0, top: 0, height: 350, above: true })
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const id = useId()
  // Blank sessions can acknowledge selectModel before the first projection arrives.
  const [confirmed, setConfirmed] = useState<{ directory: PickerProps['directory']; selection: ModelSelection }>()
  const selection = state.current ?? (confirmed?.directory === directory ? confirmed.selection : undefined)
  useEffect(() => {
    if (state.current || confirmed?.directory !== directory) setConfirmed(undefined)
  }, [directory, state.current, confirmed])
  // The host caches the catalog and coalesces concurrent loads. Rebind on
  // session changes, even when the composer reuses this component.
  const loadRef = useRef(load)
  useEffect(() => { loadRef.current = load }, [load])
  useEffect(() => {
    if (available) loadRef.current()
  }, [available, directory])
  const busy = state.pending != null
  const routes = state.groups.flatMap(provider => provider.models.map(model => ({ provider, model })))
  const current = routes.find(({ provider, model }) => provider.id === selection?.provider && model.id === selection.model)
  const name = current ? routeTitle(current) : selection?.model ?? '选择模型'
  const currentEffort = selection?.reasoningEffort ?? current?.model.reasoning?.defaultEffort ?? state.retainedEffort
  const sourceRoutes = routes.filter(route => sourceOf(route.provider.id) === path?.source)
  const groups = new Map<string, { label: string; count: number }>()
  for (const route of sourceRoutes) {
    const key = groupOf(route)
    const label = path?.source === 'guga' ? key : route.provider.name
    groups.set(key, { label, count: (groups.get(key)?.count ?? 0) + 1 })
  }
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const visible = (words.length && !path ? routes : sourceRoutes)
    .filter(route => path?.group === undefined || groupOf(route) === path.group)
    .filter(route => {
      const haystack = [modelName(route), groupOf(route), route.provider.name, showBadge(route.model)].join(' ').toLowerCase()
      return words.every(word => haystack.includes(word))
    })
  const showingModels = path?.group !== undefined || words.length > 0

  function close(restoreFocus = false) {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus()
  }

  function back() {
    setQuery('')
    if (effort) setEffort(false)
    else if (path?.group !== undefined) setPath({ source: path.source })
    else if (path) setPath(undefined)
    else close(true)
  }

  useEffect(() => {
    if (!open) return
    const reposition = () => {
      const anchor = trigger.current?.getBoundingClientRect()
      if (!anchor) return
      const width = Math.min(360, window.innerWidth - 24)
      const above = anchor.top >= window.innerHeight - anchor.bottom
      const height = Math.min(400, Math.max(0, (above ? anchor.top : window.innerHeight - anchor.bottom) - 18))
      const start = anchor.left > window.innerWidth / 2 ? anchor.right - width : anchor.left
      setPosition({
        left: Math.max(12, Math.min(start, window.innerWidth - width - 12)),
        top: above ? anchor.top - 6 : anchor.bottom + 6, height, above,
      })
    }
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target) && !trigger.current?.contains(event.target)) close()
    }
    reposition()
    document.addEventListener('pointerdown', outside)
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, { capture: true, passive: true })
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  }, [open])

  useEffect(() => {
    if (open) menu.current?.focus()
  }, [open, path, effort])

  async function submit(selection: ModelSelection) {
    if (locked || busy) return
    setError('')
    try {
      const result = await select(selection)
      if (result?.ok) {
        if (!directory.getSnapshot().current) setConfirmed({ directory, selection })
        close(true)
      }
      else setError(result?.error.message ?? '当前会话无法切换模型')
    } catch {
      setError('模型切换失败，请重试')
    }
  }

  function keyboard(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); back(); return }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const rows = [...(menu.current?.querySelectorAll<HTMLButtonElement>('.guga-model-row:not(:disabled)') ?? [])]
    if (!rows.length) return
    event.preventDefault()
    const step = event.key === 'ArrowDown' ? 1 : -1
    const index = rows.findIndex(row => row === document.activeElement)
    rows[index < 0 ? (step > 0 ? 0 : rows.length - 1) : (index + step + rows.length) % rows.length]?.focus()
  }

  if (!available) return null
  return <>
    <button type="button" className="guga-model-trigger" ref={trigger} disabled={locked} title={name}
      aria-haspopup="dialog" aria-controls={open ? id : undefined} aria-expanded={open} aria-label={'模型：' + name}
      onClick={() => {
        if (open) { close(); return }
        setPath(undefined); setQuery(''); setEffort(false); setError(''); setOpen(true); load()
      }}>
      <span>{name}</span>{currentEffort && <small>{currentEffort}</small>}<span aria-hidden="true">⌄</span>
    </button>
    {open && createPortal(
      <div ref={menu} id={id} className="guga-model-menu" role="dialog" aria-label="选择模型" tabIndex={-1}
        onKeyDown={keyboard} aria-busy={busy || state.status === 'loading'}
        onBlur={event => {
          if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)
              && event.relatedTarget !== trigger.current) close()
        }}
        style={{ left: position.left, top: position.top, maxHeight: position.height,
          transform: position.above ? 'translateY(-100%)' : undefined }}>
        <div className="guga-model-header">
          {(path || effort) && <button type="button" aria-label="返回上一级" onClick={back}>‹</button>}
          <strong>{effort ? '推理力度' : path?.group !== undefined ? groups.get(path.group)?.label ?? path.group
            : sources.find(source => source.id === path?.source)?.name ?? '选择模型'}</strong>
          {!path && !effort && current?.model.reasoning?.efforts.length
            ? <button type="button" className="guga-model-effort" onClick={() => setEffort(true)}>推理力度 ›</button> : null}
        </div>
        {!effort && <input className="guga-model-search" type="search" aria-label="搜索模型或分组"
          value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索模型或分组…" />}
        <div className="guga-model-list">
          {effort ? current?.model.reasoning?.efforts.map(level =>
            <button type="button" className="guga-model-row" key={level.id} disabled={busy}
              aria-pressed={level.id === currentEffort} onClick={() => void submit({
                provider: current.provider.id, model: current.model.id, reasoningEffort: level.id,
              })}><span>{level.name}</span>{level.id === currentEffort && <small>✓</small>}</button>)
            : showingModels ? visible.map(route => {
              const { provider, model } = route
              const selected = selection?.provider === provider.id && selection.model === model.id
              return <button type="button" className="guga-model-row" key={JSON.stringify([provider.id, model.id])}
                disabled={busy || locked} aria-pressed={selected} title={routeTitle(route)}
                onClick={() => selected ? close(true) : void submit({ provider: provider.id, model: model.id })}>
                <span>{modelName(route)}{words.length > 0 && path?.group === undefined &&
                  <small className="guga-model-context">{provider.id === PROVIDER ? DISPLAY_NAME + ' / ' + groupOf(route) : provider.name}</small>}</span>
                <small>{showBadge(model)}{selected ? ' ✓' : ''}</small>
              </button>
            }) : path ? [...groups].map(([group, value]) =>
              <button type="button" className="guga-model-row" key={group} onClick={() => setPath({ ...path, group })}>
                <span>{value.label}</span><small>{value.count} <span aria-hidden="true">›</span></small>
              </button>) : sources.map(source =>
                <button type="button" className="guga-model-row" key={source.id} onClick={() => setPath({ source: source.id })}>
                  <span>{source.name}</span><small aria-hidden="true">›</small>
                </button>)}
          {!effort && (path || showingModels) && (showingModels ? !visible.length : !groups.size) &&
            <p className="guga-model-note" role="status">{state.status === 'loading' ? '正在读取模型…'
              : words.length ? '没有匹配的模型' : path?.source === 'guga' ? '暂无模型，可在设置中检查咕嘎连接' : '暂无可用模型'}</p>}
          {!effort && state.failures.filter(failure => !path || sourceOf(failure.id) === path.source).map(failure =>
            <p className="guga-model-note" key={failure.id}>{failure.name}：{failure.message}</p>)}
          {(error || state.error) && <p role="alert" className="guga-model-note">{error || state.error}</p>}
          {!error && (state.error || state.failures.length > 0) && <button type="button" onClick={load}>重试</button>}
        </div>
      </div>, document.body)}
  </>
}
