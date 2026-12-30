import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-store'
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type { InputState } from '@deepseek-ai/dsh-client-ui-conversation/client'

type Props = PropsRuntime<'conversation.input.overlay'> & {
  // The optional session UI module contributes this hook at runtime.
  useSession?: SnapshotSelectorHook<SessionSnapshot>
  directory: Pick<ModelSelectInjected['directory'], 'getSnapshot' | 'subscribe'>
}

let enabled = false
let revision = 0
let pending: Promise<void> | undefined
const subscribers = new Set<() => void>()
const headers = { 'x-dsh-guga': '1', accept: 'application/json' }

export function publishPrediction(value: boolean) {
  revision++
  enabled = value
  for (const update of subscribers) update()
}

function readPreference() {
  if (pending) return
  const before = revision
  pending = fetch('/guga/prediction', { headers, credentials: 'same-origin', redirect: 'error', cache: 'no-store' })
    .then(async response => {
      const body = response.ok ? await response.json() : null
      if (revision === before) publishPrediction(body?.enabled === true)
    }).catch(() => { if (revision === before) publishPrediction(false) })
    .finally(() => { pending = undefined })
}

function subscribe(update: () => void) {
  if (!subscribers.size) {
    readPreference()
    window.addEventListener('focus', readPreference)
  }
  subscribers.add(update)
  return () => {
    subscribers.delete(update)
    if (!subscribers.size) window.removeEventListener('focus', readPreference)
  }
}

export function emptyRevision(s: InputState) {
  return !s.draft && !s.claim && s.phase === 'plain' && s.attachmentIds?.length === 0 &&
    s.occurrences?.length === 0 && s.queue?.length === 0 ? s.draftRev : -1
}

// 0.4.1 reconciles queued, admitting and steering inputs into one inbox.
// Unknown snapshots must not start an extra, potentially billable request.
export function submissionsSettled(s: {
  inbox?: { hasUnsettled: boolean }
  pendingSubmissions?: readonly unknown[]
}) {
  return s.inbox ? s.inbox.hasUnsettled === false : s.pendingSubmissions?.length === 0
}

type Ghost = { host: HTMLElement; editor: HTMLElement; text: string; draftRev: number }

export function PredictionOverlay(props: Props) {
  return props.useSession && typeof props.useInput === 'function' && typeof props.inputActions?.captureInsertion === 'function'
    && typeof props.inputActions?.insertText === 'function'
    ? <ActiveOverlay {...props} useSession={props.useSession} /> : null
}

function ActiveOverlay({ useSession, useInput, inputActions, directory }: Required<Pick<Props, 'useSession' | 'useInput' | 'inputActions' | 'directory'>>) {
  const anchor = useRef<HTMLSpanElement>(null)
  const active = useSyncExternalStore(subscribe, () => enabled)
  const sessionId = useSession(s => s.sessionId)
  const running = useSession(s => s.running)
  const available = useSession(s => !s.subagent && !s.removed && s.openState === 'open' &&
    !s.promptError && !s.lastAgentError && submissionsSettled(s))
  const draftRev = useInput(emptyRevision)
  const selection = useSyncExternalStore(fn => directory.subscribe(fn), () => directory.getSnapshot().current)
  const provider = selection?.provider
  const model = selection?.model
  const previous = useRef<{ sessionId: string; provider?: string; model?: string } | null>(null)
  const [ghost, setGhost] = useState<Ghost>()

  useEffect(() => {
    const was = previous.current
    previous.current = running && active ? { sessionId, provider, model } : null
    setGhost(undefined)
    if (!was || running || !active || !available || draftRev < 0 || !provider || !model ||
      was.sessionId !== sessionId || was.provider !== provider || was.model !== model) return
    const card = anchor.current?.closest<HTMLElement>('[data-composer-card]')
    const editor = card?.querySelector<HTMLElement>('[data-input-scroll] [role="textbox"][contenteditable="true"]')
    if (!card || !editor || !card.getClientRects().length || document.hidden) return
    const abort = new AbortController()
    const { signal } = abort
    const clear = () => { abort.abort(); setGhost(undefined) }
    const matches = () => {
      const current = directory.getSnapshot().current
      return enabled && !signal.aborted && !document.hidden && editor.isConnected &&
        current?.provider === provider && current.model === model && editor.textContent === '' &&
        editor.contentEditable === 'true' && editor.getAttribute('aria-disabled') !== 'true'
    }
    document.addEventListener('visibilitychange', clear, { signal })
    editor.addEventListener('compositionstart', clear, { signal })
    editor.addEventListener('beforeinput', clear, { signal })
    editor.addEventListener('paste', clear, { signal })
    const timer = window.setTimeout(async () => {
      if (!matches()) return
      try {
        const response = await fetch('/guga/predict', {
          method: 'POST', credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal,
          headers: { ...headers, 'content-type': 'application/json' },
          body: JSON.stringify({ sessionId, provider, model }),
        })
        if (!response.ok) return
        const { text } = await response.json()
        const host = card.querySelector<HTMLElement>('[data-composer-placeholder]')
        if (matches() && host && typeof text === 'string' && text.trim() && text.length <= 180) {
          setGhost({ host, editor, text, draftRev })
        }
      } catch { /* An unavailable prediction must never interrupt editing. */ }
    }, 350)
    return () => { window.clearTimeout(timer); abort.abort() }
  }, [active, sessionId, running, available, draftRev, provider, model, directory])

  function accept(item: Ghost) {
    if (!enabled || running || !available || item.draftRev !== draftRev || !item.editor.isConnected ||
      item.editor.textContent !== '' || !item.host.isConnected || !item.editor.isContentEditable) return false
    const span = inputActions.captureInsertion()
    if (span.draftRev !== draftRev || span.start !== 0 || span.end !== 0) return false
    const inserted = inputActions.insertText(item.text, span)
    if (inserted) { item.editor.focus({ preventScroll: true }); setGhost(undefined) }
    return inserted
  }

  useEffect(() => {
    if (!ghost) return
    const { editor } = ghost
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.repeat ||
        e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || document.activeElement !== editor) return
      if (e.key === 'Escape') setGhost(undefined)
      else if (e.key !== 'Tab' || !accept(ghost)) return
      e.preventDefault()
      e.stopPropagation()
    }
    editor.addEventListener('keydown', key)
    return () => editor.removeEventListener('keydown', key)
  }, [ghost, inputActions, draftRev, active, running, available])

  const visible = ghost && active && !running && available && draftRev === ghost.draftRev
  return <>
    <span hidden ref={anchor} />
    {visible && <>
      <span className="guga-prediction-announcement" role="status">预测输入，按 Tab 采用，Esc 忽略。{ghost.text}</span>
      {createPortal(<span className="guga-prediction" title={ghost.text}
        onPointerDown={e => e.preventDefault()}
        onClick={e => { e.stopPropagation(); accept(ghost) }}>
        <span>{ghost.text}</span>
        <kbd><span className="guga-tab">⇥ Tab</span><span className="guga-tap">采用</span></kbd>
      </span>, ghost.host)}
    </>}
  </>
}
