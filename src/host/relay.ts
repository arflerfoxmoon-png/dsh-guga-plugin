import type { EndpointState, Latencies, Probe } from '../protocol.ts'
import { array, endpoint, object, str, type Fetch } from './gateway.ts'
import { groupHeaders } from './pricing.ts'
import { events } from './wire-stream.ts'

export function relayEndpoint(state: EndpointState) {
  return endpoint(state.customEndpoint.enabled ? state.customEndpoint.url : state.directLink ? state.directEndpoint : state.baseURL)
}

async function latency(fetcher: Fetch, url: string) {
  const started = performance.now()
  try {
    const response = await fetcher(endpoint(url) + '/api/status', { redirect: 'error', signal: AbortSignal.timeout(5000) })
    const elapsed = Math.round(performance.now() - started)
    await response.body?.cancel().catch(() => {})
    return response.ok ? elapsed : null
  } catch { return null }
}

export async function ping(fetcher: Fetch, state: EndpointState): Promise<Latencies> {
  const [cfMs, directMs, customMs] = await Promise.all([
    latency(fetcher, state.baseURL), latency(fetcher, state.directEndpoint),
    state.customEndpoint.url ? latency(fetcher, state.customEndpoint.url) : Promise.resolve(null),
  ])
  return { cfMs, directMs, customMs }
}

function probeText(value: unknown) {
  const choice = object(array(object(value).choices)[0])
  const message = object(choice.message ?? choice.delta)
  return { answer: str(message.content), reasoning: str(message.reasoning_content ?? message.reasoning) }
}

export async function probe(fetcher: Fetch, baseURL: string, key: string, model: string, ref?: string): Promise<Probe> {
  const started = performance.now()
  const result = (ok: boolean, message: string) => ({ ok, message, elapsedMs: Math.round(performance.now() - started) })
  const signal = AbortSignal.timeout(15_000)
  try {
    const response = await fetcher(baseURL + '/v1/chat/completions', {
      method: 'POST', redirect: 'error', signal,
      headers: { ...groupHeaders(ref), authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: 8, messages: [{ role: 'user', content: 'ping' }] }),
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      return result(false, 'HTTP ' + response.status)
    }
    let visible = ''
    let reasoning = ''
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      for await (const event of events(response, signal)) {
        if (event.data.trim() === '[DONE]') break
        const data = object(JSON.parse(event.data))
        if (data.error || event.event === 'error') return result(false, '模型返回错误')
        const part = probeText(data)
        visible += part.answer
        reasoning += part.reasoning
        if (visible.trim()) break
      }
    } else {
      const raw = await response.text()
      if (raw.trimStart().startsWith('data:')) {
        for await (const event of events(new Response(raw), signal)) {
          if (event.data.trim() === '[DONE]') break
          const part = probeText(JSON.parse(event.data))
          visible += part.answer
          reasoning += part.reasoning
        }
      } else {
        const part = probeText(JSON.parse(raw))
        visible = part.answer
        reasoning = part.reasoning
      }
    }
    return (visible || reasoning).trim() ? result(true, '模型已响应') : result(false, '模型未返回内容')
  } catch { return result(false, signal.aborted ? '模型响应超时' : '无法读取模型响应') }
}
