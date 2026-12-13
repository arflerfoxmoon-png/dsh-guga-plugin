import type { SlotCore } from '@deepseek-ai/dsh-client-ui-slots'

// Subscription Hub contributes controls to the native model picker's child slots.
// Watch independent slots to avoid toggling the override in response to itself.
export function mountModelOverride(slots: Pick<SlotCore, 'entries' | 'subscribe'>, mount: () => () => void) {
  let unmount: (() => void) | undefined
  function sync() {
    const native = slots.entries('settings.section').some(entry => entry.options.id === 'subscription-hub')
      || slots.entries('conversation.input.right').some(entry => entry.options.id === 'codex-subscription-quota')
    if (native) {
      unmount?.()
      unmount = undefined
    } else {
      unmount ??= mount()
    }
  }
  sync()
  const stopSettings = slots.subscribe('settings.section', sync)
  const stopComposer = slots.subscribe('conversation.input.right', sync)
  return () => {
    stopSettings()
    stopComposer()
    unmount?.()
  }
}
