import { expect, it } from 'vitest'
import { mountModelOverride } from '../src/client/model-compat.ts'

for (const first of [true, false]) {
  it('leaves native controls available with Subscription Hub, hub first: ' + first, () => {
    const ids = new Map<string, string>()
    const listeners = new Map<string, () => void>()
    const set = (key: string, id: string) => { ids.set(key, id); listeners.get(key)?.() }
    if (first) set('settings.section', 'subscription-hub')
    let mounted = 0
    const dispose = mountModelOverride({
      entries: key => [{ component: null, options: { id: ids.get(key) } }],
      subscribe: (key, fn) => { listeners.set(key, fn); return () => listeners.delete(key) },
    }, () => { mounted++; return () => { mounted-- } })
    expect(mounted).toBe(first ? 0 : 1)
    set('settings.section', 'subscription-hub')
    expect(mounted).toBe(0)
    set('conversation.input.right', 'codex-subscription-quota')
    set('settings.section', 'other')
    expect(mounted).toBe(0)
    set('conversation.input.right', 'other')
    expect(mounted).toBe(1)
    dispose()
    expect(mounted).toBe(0)
    expect(listeners.size).toBe(0)
  })
}
