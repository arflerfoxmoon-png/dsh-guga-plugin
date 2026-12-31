import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
  type ComponentType, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { ModelSelection } from '@deepseek-ai/dsh-api-session-controller/types'
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-store'
import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import { PROVIDER, splitRoute, type ModelUsage } from '../protocol.ts'
import { categoriesFor, indexRoutes, matchingModels, routeTitle, sourceOf, sources, type Choice, type Source } from './model-tree.ts'
import { refreshModels } from './refresh-models.ts'
import { useTheme } from './theme.ts'
import lightLogo from './assets/guga-logo-h-green.svg'
import darkLogo from './assets/guga-logo-h-green-dark.svg'
import terrain from './assets/terrain-full.svg'
import './guga.css'

type PickerProps = Pick<ModelSelectInjected, 'select'> & {
  locked: boolean
  available: boolean
  directory: Pick<ModelSelectInjected['directory'], 'getSnapshot' | 'subscribe'>
  load: (refreshNative: boolean) => void | Promise<void>
  resolveText?: ModelSelectInjected['resolveText']
  useSession?: SnapshotSelectorHook<SessionSnapshot>
  useDocumentPortal?: () => ComponentType<{ children?: ReactNode }>
}

function LegacyPortal({ children }: { children?: ReactNode }) {
  return createPortal(children, document.body)
}

const paths = {
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  refresh: 'M20 11a8 8 0 0 0-14-4L4 10m0-6v6h6m-6 3a8 8 0 0 0 14 4l2-3m0 6v-6h-6',
  check: 'm5 12 4 4L19 6',
  close: 'm6 6 12 12M18 6 6 18',
  down: 'm6 9 6 6 6-6',
}

function Icon({ name }: { name: keyof typeof paths }) {
  return <svg width="16" height="16" aria-hidden="true" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>
}

function selected(row: Choice, selection?: ModelSelection | null) {
  return row.provider.id === selection?.provider && row.model.id === selection.model
}

export function ModelMenu(props: PickerProps) {
  return props.useSession ? <SessionMenu {...props} useSession={props.useSession}/> : <Menu {...props}/>
}

function SessionMenu({ useSession, ...props }: PickerProps & Required<Pick<PickerProps, 'useSession'>>) {
  const running = useSession(s => s.running)
  return <Menu {...props} running={running}/>
}

function Menu({ locked, available, directory, load, select, resolveText, useDocumentPortal = () => LegacyPortal,
  running = false }: PickerProps & { running?: boolean }) {
  const state = useSyncExternalStore(fn => directory.subscribe(fn), () => directory.getSnapshot())
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const Portal = useDocumentPortal()
  const id = useId()
  // Blank sessions can acknowledge selectModel before the first projection arrives.
  const [confirmed, setConfirmed] = useState<{ directory: PickerProps['directory']; selection: ModelSelection }>()
  const selection = state.current ?? (confirmed?.directory === directory ? confirmed.selection : undefined)
  useEffect(() => {
    if (state.current || confirmed?.directory !== directory) setConfirmed(undefined)
  }, [directory, state.current, confirmed])
  useEffect(() => { setOpen(false) }, [directory, locked, available])

  const routes = useMemo(() => indexRoutes(state.groups, resolveText), [state.groups, resolveText])
  const hasGuga = state.groups.some(group => group.id === PROVIDER)
  const [usage, setUsage] = useState<ModelUsage>([])
  // Refresh from the local host when a turn ends. Opening, searching, and
  // selecting never generate a billable request or increment any counters.
  useEffect(() => {
    if (!available || running) return
    const controller = new AbortController()
    const { signal } = controller
    void fetch('/guga/modelUsage', {
      headers: { 'x-dsh-guga': '1', accept: 'application/json' },
      credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal,
    }).then(async response => {
      const body = response.ok ? await response.json() : null
      if (!signal.aborted) setUsage(Array.isArray(body?.usage) ? body.usage : [])
    }).catch(() => { if (!signal.aborted) setUsage([]) })
    return () => controller.abort()
  }, [directory, available, running, hasGuga])
  const current = routes.find(row => selected(row, selection))
  const name = current ? routeTitle(current) : selection?.provider === PROVIDER
    ? splitRoute(selection.model).model : selection?.model ?? '选择模型'
  const effort = selection?.reasoningEffort ?? current?.model.reasoning?.defaultEffort
  const selectedLevel = current?.model.reasoning?.efforts.find(item => item.id === effort)
  const caption = current?.provider.id === PROVIDER && effort && !selectedLevel ? '重选力度'
    : current?.model.reasoning ? selectedLevel?.name ?? effort ?? '默认' : current && state.retainedEffort

  function close(restoreFocus = false) {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus({ preventScroll: true })
  }

  if (!available) return null
  return <>
    <button type="button" className="guga-model-trigger" ref={trigger} disabled={locked}
      aria-haspopup="dialog" aria-controls={open ? id : undefined} aria-expanded={open}
      title={current?.title ?? name} aria-label={'模型：' + name + (caption ? ' · ' + caption : '')}
      onClick={() => setOpen(!open)}>
      <span>{name}</span>{caption && <small>{caption}</small>}<Icon name="down"/>
    </button>
    {open && !locked && <Portal>
      <Picker id={id} trigger={trigger} routes={routes} usage={usage} current={current} selection={selection}
        effort={effort} state={state} load={load} close={close}
        submit={async next => {
          const result = await select(next)
          if (!result?.ok) throw new Error(result?.error.message || '当前会话无法切换模型')
          if (!directory.getSnapshot().current) setConfirmed({ directory, selection: next })
        }}/>
    </Portal>}
  </>
}

type PanelProps = {
  id: string
  trigger: RefObject<HTMLButtonElement>
  routes: Choice[]
  current?: Choice
  selection?: ModelSelection
  effort?: string
  state: ReturnType<PickerProps['directory']['getSnapshot']>
  load: PickerProps['load']
  usage: ModelUsage
  close(restoreFocus?: boolean): void
  submit(selection: ModelSelection): Promise<void>
}

function Picker({ id, trigger, routes, current, selection, effort, state, usage, load, close, submit }: PanelProps) {
  const theme = useTheme()
  const menu = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [source, setSource] = useState<Source>(() => selection ? sourceOf(selection.provider)
    : routes.some(row => row.source === 'guga') ? 'guga' : routes[0]?.source ?? 'guga')
  const [series, setSeries] = useState<string>()
  const [allSources, setAllSources] = useState(false)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const busy = saving || state.pending != null
  const searching = !!query.trim()
  // Do not move a billing group under the pointer while the picker is open.
  const [weights] = useState(usage)
  const { sections, counts } = useMemo(() => matchingModels(routes, query, weights), [routes, query, weights])
  const scoped = sections.filter(section => section.source === source)
  const categories = categoriesFor(scoped)
  const family = series && categories.some(([name]) => name === series) ? series : undefined
  const visible = allSources ? sections : family ? scoped.filter(item => item.series === family) : scoped
  const branded = source === 'guga' && !allSources
  const levels = current?.model.reasoning
  // An older session can retain a level even after all controls disappear.
  // Let the user clear it without changing their model or billing group.
  const staleEffort = current?.provider.id === PROVIDER && effort && !levels?.efforts.some(item => item.id === effort)
  const hideOff = current?.provider.id === 'deepseek-account' || current?.provider.id === 'deepseek-official'

  useLayoutEffect(() => {
    const anchor = trigger.current!
    const panel = menu.current!
    const doc = anchor.ownerDocument
    const win = doc.defaultView!
    const reposition = (event?: Event) => {
      if (event?.target instanceof Node && panel.contains(event.target)) return
      const rect = anchor.getBoundingClientRect()
      const viewport = win.visualViewport
      const left = viewport?.offsetLeft ?? 0
      const top = viewport?.offsetTop ?? 0
      const w = viewport?.width ?? win.innerWidth
      const h = viewport?.height ?? win.innerHeight
      const width = Math.min(580, w - 24)
      const start = rect.left > left + w / 2 ? rect.right - width : rect.left
      const above = rect.top - top >= top + h - rect.bottom
      const space = (above ? rect.top - top : top + h - rect.bottom) - 18
      const height = Math.min(456, h - 24, Math.max(space, 304))
      const y = above ? rect.top - height - 6 : rect.bottom + 6
      Object.assign(panel.style, {
        left: Math.max(left + 12, Math.min(start, left + w - width - 12)) + 'px',
        top: Math.max(top + 12, Math.min(y, top + h - height - 12)) + 'px',
        width: width + 'px', height: height + 'px',
      })
    }
    const outside = (event: PointerEvent) => {
      const path = event.composedPath()
      if (!path.includes(panel) && !path.includes(anchor)) close()
    }
    reposition()
    if (win.matchMedia('(pointer: fine)').matches) search.current?.focus({ preventScroll: true })
    else panel.focus({ preventScroll: true })
    doc.addEventListener('pointerdown', outside, true)
    win.addEventListener('resize', reposition)
    win.addEventListener('scroll', reposition, true)
    win.visualViewport?.addEventListener('resize', reposition)
    win.visualViewport?.addEventListener('scroll', reposition)
    return () => {
      doc.removeEventListener('pointerdown', outside, true)
      win.removeEventListener('resize', reposition)
      win.removeEventListener('scroll', reposition, true)
      win.visualViewport?.removeEventListener('resize', reposition)
      win.visualViewport?.removeEventListener('scroll', reposition)
    }
  }, [trigger])

  useLayoutEffect(() => {
    if (!list.current) return
    list.current.scrollTop = 0
    menu.current?.querySelector<HTMLElement>('nav [aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [source, family, allSources, query])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 2500)
    return () => window.clearTimeout(timer)
  }, [notice])

  async function refresh() {
    if (refreshing || busy) return
    setRefreshing(true)
    setError('')
    setNotice('')
    try {
      const relay = allSources ? routes.some(row => row.source === 'guga') : source === 'guga'
      if (relay) await refreshModels()
      await load(allSources || !relay)
      setNotice('目录已刷新')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '刷新失败，请稍后重试。')
    } finally {
      setRefreshing(false)
    }
  }

  async function choose(next: ModelSelection) {
    if (busy) return
    setError('')
    setSaving(true)
    try {
      await submit(next)
      if (menu.current) close(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '模型切换失败，请重试')
      setSaving(false)
    }
  }

  function changeQuery(value: string) {
    setQuery(value)
    setSeries(undefined)
    if (!value.trim()) setAllSources(false)
    setNotice('')
  }

  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return
    const target = event.target as HTMLElement
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (query) { changeQuery(''); search.current?.focus() }
      else close(true)
      return
    }
    if (target.tagName === 'SELECT' || (!event.key.startsWith('Arrow') && event.key !== 'Enter')) return
    const nav = !!target.closest('nav')
    const buttons = (inNav: boolean) => Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(
      inNav ? 'nav button' : '.guga-model-row:not(:disabled)'))
    const rows = buttons(nav)
    const index = rows.indexOf(target as HTMLButtonElement)
    if (target === search.current && event.key === 'Enter' && searching && rows.length === 1) {
      event.preventDefault()
      rows[0].click()
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      rows[index < 0 ? (step > 0 ? 0 : rows.length - 1) : (index + step + rows.length) % rows.length]?.focus()
    } else if (index >= 0 && event.key === (nav ? 'ArrowRight' : 'ArrowLeft')) {
      event.preventDefault()
      const other = buttons(!nav)
      ;(other.find(button => button.getAttribute('aria-pressed') === 'true') ?? other[0])?.focus()
    }
  }

  function category(label: string, count: number, next?: string) {
    return <button type="button" key={next ?? 'all'} aria-pressed={!allSources && next === family}
      onClick={() => { setAllSources(false); setSeries(next) }}>
      <span>{label}</span><small>{count}</small>
    </button>
  }

  return <div ref={menu} className="guga-model-menu" id={id} data-guga-theme={theme}
    data-source={branded ? 'guga' : 'native'}
    style={branded ? { '--guga-terrain': `url("${terrain}")` } as CSSProperties : undefined}
    role="dialog" aria-label="选择模型" tabIndex={-1} onKeyDown={keyboard} aria-busy={busy || refreshing}
    onBlur={event => {
      const next = event.relatedTarget
      if (next && next !== trigger.current && !event.currentTarget.contains(next)) close()
    }}>
    <div className="guga-model-header">
      <div className="guga-model-sources" role="group" aria-label="模型来源">
        {(Object.keys(sources) as Source[]).map(key => <button type="button" key={key}
          aria-label={sources[key]} aria-pressed={!allSources && source === key} onClick={() => {
            setSource(key); setAllSources(false); setSeries(undefined); setNotice(''); setError('')
          }}>
          {key === 'guga' && branded ? <img src={theme === 'dark' ? darkLogo : lightLogo} alt=""/> : sources[key]}
        </button>)}
      </div>
      <div className="guga-model-search">
        <Icon name="search"/>
        <input ref={search} type="search" aria-label="搜索模型或分组" placeholder="搜索模型、分组或倍率"
          value={query} onChange={event => changeQuery(event.target.value)}/>
        {query && <button type="button" aria-label="清空搜索" onClick={() => { changeQuery(''); search.current?.focus() }}>
          <Icon name="close"/>
        </button>}
      </div>
      <button type="button" className="guga-model-refresh" aria-label="刷新目录" title="刷新目录"
        disabled={refreshing || busy} onClick={() => void refresh()}>
        <Icon name="refresh"/><span>{refreshing ? '刷新中' : '刷新目录'}</span>
      </button>
    </div>
    {(error || state.error) && <p role="alert" className="guga-model-note">{error || state.error}</p>}
    <div className="guga-model-columns">
      <nav aria-label="模型系列">
        {searching && <button type="button" aria-pressed={allSources}
          onClick={() => { setAllSources(true); setSeries(undefined) }}>
          <span>全部来源</span><small>{sections.length}</small>
        </button>}
        {category('全部模型', counts[source])}
        {categories.map(([name, { count }]) => category(name, count, name))}
      </nav>
      <div className="guga-model-list" ref={list} role="group" aria-label="模型与分组">
        {visible.map(section => <section key={section.key}>
          <div className="guga-model-heading">
            <strong>{section.name}{section.capacity && <span className="guga-model-window"
              title={'上下文窗口 ' + section.capacity}>{section.capacity}</span>}</strong>
            <small>{allSources ? sources[section.source] : section.rows.length + (section.source === 'guga' ? ' 个分组' : ' 个来源')}</small>
          </div>
          {section.rows.map(row => {
            const active = selected(row, selection)
            const title = row.title
            const badge = section.capacity ? row.rate : row.badge
            return <button type="button" className="guga-model-row" key={row.id} title={title}
              aria-label={title + (row.badge ? ' ' + row.badge : '')} aria-pressed={active} disabled={busy}
              onClick={() => active ? close(true) : void choose({ provider: row.provider.id, model: row.model.id })}>
              <span>{section.name === row.name ? row.label : row.title}</span>
              {badge && <small>{badge}</small>}
              {active && <Icon name="check"/>}
            </button>
          })}
        </section>)}
        {!visible.length && <p className="guga-model-note guga-model-empty" role="status">
          {refreshing || (state.status === 'loading' && !routes.length) ? '正在加载模型…'
            : searching ? (sections.length ? '其他来源有匹配项，请查看「全部来源」。' : '没有匹配的模型') : source === 'official' || source === 'custom'
              ? '暂无可用模型，请在 DSH 设置中配置。' : '暂无模型，请点「刷新目录」。'}
        </p>}
        {state.failures.filter(failure => allSources || sourceOf(failure.id) === source).map(failure =>
          <p className="guga-model-note" key={failure.id}>{failure.name}：{failure.message}</p>)}
      </div>
    </div>
    <div className="guga-model-footer">
      <span className="guga-model-status" role="status" title={current?.title}>
        {notice || (current ? <><span><i/>{current.name}</span><span>{current.label}</span></> : selection && state.routable === false
          ? '当前模型不可用' : '请选择模型')}
      </span>
      {current && (staleEffort || !!levels?.efforts.length) && <label className="guga-model-effort">
        推理力度
        <select aria-label="推理力度" value={effort ?? ''} disabled={busy}
          onChange={event => void choose({ provider: current.provider.id, model: current.model.id,
            ...(event.target.value && { reasoningEffort: event.target.value }) })}>
          {staleEffort && <option value={effort} disabled>重选力度</option>}
          {!levels?.defaultEffort && <option value="">默认</option>}
          {levels?.efforts.filter(item => !hideOff || item.id !== 'off' || item.id === levels.defaultEffort)
            .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>}
    </div>
  </div>
}
