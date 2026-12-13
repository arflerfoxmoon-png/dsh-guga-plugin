// The picker and the settings fallback share one explicit user action.
let pending: Promise<void> | undefined

export function refreshModels() {
  return pending ??= fetch('/guga/refreshModels', {
    method: 'POST', credentials: 'same-origin', redirect: 'error',
    headers: { 'x-dsh-guga': '1', accept: 'application/json' },
  }).catch(() => { throw new Error('网络连接失败，请稍后重试。') }).then(async response => {
    if (response.status === 401 || response.status === 403) throw new Error('请在设置中重新连接咕嘎账户。')
    if (!response.ok || (await response.json().catch(() => null))?.ok !== true) throw new Error('刷新失败，请稍后重试。')
  }).finally(() => { pending = undefined })
}
