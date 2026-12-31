import { createRoot } from 'react-dom/client'
import { GugaConnection } from '../src/client/connection.tsx'
import { ModelMenu } from '../src/client/model-menu.tsx'
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'
const root = createRoot(document.getElementById('root')!)
const query = new URLSearchParams(location.search)
const blank = query.has('blank')
const cold = query.has('cold')
const reasoning = { defaultEffort: 'high', efforts: [{ id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' }] }
if (blank || cold || query.has('models')) {
  document.documentElement.style.colorScheme = 'light dark'
  let snapshot: ModelDirectoryState = {
    current: blank ? null : query.has('stale') ? { provider: 'guga', model: '通用::qwen3.5-plus', reasoningEffort: 'medium' }
      : { provider: 'guga', model: 'DeepSeek-0.8x-破甲::deepseek-v4-pro' },
    routable: blank ? null : true, pending: null, status: blank ? 'loading' : 'ready', failures: [], error: null,
    groups: [
      { id: 'deepseek-official', name: 'DeepSeek API', models: [
        { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', reasoning },
        { id: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash', reasoning },
      ] },
      { id: 'deepseek-account', name: 'DeepSeek 账号', models: [{ id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', reasoning }] },
      { id: 'guga', name: '咕嘎 API', models: [
        { id: 'DeepSeek-0.8x-破甲::deepseek-v4-pro', name: 'deepseek-v4-pro', reasoning, badge: { text: '0.8x · 1m', tone: 'neutral' } },
        { id: 'DeepSeek-0.08x-福利::deepseek-v4-pro', name: 'deepseek-v4-pro', badge: { text: '0.08x · 1m', tone: 'neutral' } },
        { id: 'DeepSeek-0.08x-福利::deepseek-v4-flash', name: 'deepseek-v4-flash', badge: { text: '0.08x · 1m', tone: 'neutral' } },
        { id: 'Auto 智能路由::deepseek-v4-flash', name: 'deepseek-v4-flash', badge: { text: 'Auto · 1m', tone: 'neutral' } },
        { id: 'GPT-0.35x-高缓存满血::gpt-5.6-sol', name: 'gpt-5.6-sol', badge: { text: '0.35x · 1.1m', tone: 'neutral' },
          reasoning: { defaultEffort: 'medium', efforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'].map(id => ({ id, name: id })) } },
        { id: 'GPT-长上下文-高缓存优先-备用分组::openai/gpt-5.6-codex-long-context', name: 'gpt-5.6-codex-long-context', badge: { text: '¥0.0425/次 · 1.2m', tone: 'neutral' } },
        { id: 'Claude-标准::claude-sonnet-4-6', name: 'claude-sonnet-4-6' },
        { id: 'Gemini-原生::gemini-3.1-pro', name: 'gemini-3.1-pro' },
        { id: '通用::qwen3.5-plus', name: 'qwen3.5-plus' },
        { id: '通用::glm-5', name: 'glm-5' },
        { id: '通用::kimi-k2.5', name: 'kimi-k2.5' },
      ] },
      { id: 'custom', name: '开发环境', models: [
        { id: 'custom-1', name: '开发环境模型' },
        { id: 'gpt-4o', name: 'GPT-4o', reasoning },
        { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', reasoning },
      ] },
      { id: 'custom-b', name: '备用线路', models: [{ id: 'gpt-4o', name: 'GPT-4o', reasoning }] },
    ],
  }
  const ready = snapshot
  if (cold) {
    snapshot = { ...ready, current: null, groups: [], status: 'idle', routable: null }
  }
  let loads = 0
  document.body.dataset.loads = '0'
  const listeners = new Set<() => void>()
  root.render(<div style={{ position: 'absolute', bottom: 70, left: 'max(12px, 50% - 290px)' }}>
    <ModelMenu locked={false} available load={native => {
      document.body.dataset.loads = String(++loads)
      document.body.dataset.native = String(native)
      if (!cold || snapshot.status !== 'idle') return
      snapshot = ready
      for (const fn of listeners) fn()
    }} directory={{
      getSnapshot: () => snapshot,
      subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn) } },
    }} select={async current => {
      if (query.has('reject')) throw new Error('当前会话无法切换模型')
      document.body.dataset.selected = current.provider + '/' + current.model
      document.body.dataset.effort = current.reasoningEffort ?? ''
      if (blank) {
        return { ok: true, value: undefined }
      }
      snapshot = { ...snapshot, current }
      for (const fn of listeners) fn()
      return { ok: true, value: undefined }
    }}/>
  </div>)
} else root.render(<GugaConnection/>)
