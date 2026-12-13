import { createRoot } from 'react-dom/client'
import { GugaSection } from '../src/client/GugaSection.tsx'
import { ModelMenu } from '../src/client/model-menu.tsx'
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import { BASE_URL, DIRECT_ENDPOINT, type Status } from '../src/protocol.ts'

const status: Status = {
  connected: true, baseURL: BASE_URL, directEndpoint: DIRECT_ENDPOINT, directLink: true,
  customEndpoint: { enabled: false, url: '' }, antiDegrade: true,
  announcement: 'Gemini 4 已加入国内高速直连线路。各分组倍率可在模型目录中查看。',
  wallet: {
    username: 'relay.operator', balance: 138.72, used: 41.83, requests: 1286,
    packages: [{ id: 'pass', name: 'Claude 周通行证', remaining: 32.4, total: 50, expiry: '2026-12-02' }],
    subscriptions: [],
  },
}
const root = createRoot(document.getElementById('root')!)
const blank = location.search === '?blank'
const cold = location.search === '?cold'
if (blank || cold || location.search === '?models') {
  document.documentElement.style.colorScheme = 'light dark'
  let snapshot: ModelDirectoryState = {
    current: blank ? null : { provider: 'guga', model: 'DeepSeek-0.8x-破甲::deepseek-v4-pro' },
    routable: blank ? null : true, pending: null, status: blank ? 'loading' : 'ready', failures: [], error: null,
    groups: [
      { id: 'deepseek', name: 'DeepSeek API', models: [{ id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' }] },
      { id: 'guga', name: '咕嘎 API', models: [
        { id: 'DeepSeek-0.8x-破甲::deepseek-v4-pro', name: 'deepseek-v4-pro', reasoning: { defaultEffort: 'high', efforts: [{ id: 'high', name: 'High' }] }, badge: { text: '0.8x', tone: 'neutral' } },
        { id: 'DeepSeek-0.08x-福利::deepseek-v4-pro', name: 'deepseek-v4-pro', badge: { text: '0.08x', tone: 'neutral' } },
        { id: 'DeepSeek-0.08x-福利::deepseek-v4-flash', name: 'deepseek-v4-flash', badge: { text: '0.08x', tone: 'neutral' } },
        { id: 'GPT-0.35x-高缓存满血::gpt-5.6-sol', name: 'gpt-5.6-sol' },
      ] },
      { id: 'custom', name: '开发环境', models: [{ id: 'custom-1', name: '开发环境模型' }] },
    ],
  }
  const ready = snapshot
  if (cold) {
    snapshot = { ...ready, current: null, groups: [], status: 'idle', routable: null }
  }
  let loads = 0
  document.body.dataset.loads = '0'
  const listeners = new Set<() => void>()
  root.render(<div style={{ position: 'absolute', bottom: 120, left: 24 }}>
    <ModelMenu locked={false} available load={() => {
      document.body.dataset.loads = String(++loads)
      if (!cold || snapshot.status !== 'idle') return
      snapshot = ready
      for (const fn of listeners) fn()
    }} directory={{
      getSnapshot: () => snapshot,
      subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn) } },
    }} select={async current => {
      if (blank) {
        document.body.dataset.selected = current.provider + '/' + current.model
        return { ok: true, value: undefined }
      }
      snapshot = { ...snapshot, current }
      for (const fn of listeners) fn()
      return { ok: true, value: undefined }
    }}/>
  </div>)
} else root.render(<GugaSection status={status}/>)
