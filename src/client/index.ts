import type { Context } from '@deepseek-ai/cordis'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { SlotCore } from '@deepseek-ai/dsh-client-ui-slots'
import { GugaConnection } from './connection.tsx'
import { Emblem } from './components.tsx'
import { mountModelOverride } from './model-compat.ts'
import { PredictionOverlay } from './prediction.tsx'
import { ModelMenu } from './model-menu.tsx'
import { DISPLAY_NAME } from '../protocol.ts'

export const inject = ['slots']

export function apply(ctx: Context): void {
  const slots = ctx.get('slots') as Pick<SlotCore, 'register'> & {
    inject(slot: 'settings.section' | 'settings.section.icon', mount: () => () => void): void
  }
  slots.inject('settings.section', () => slots.register({
    name: 'settings.section', id: 'guga', order: -5, label: DISPLAY_NAME,
  }, GugaConnection))
  // Earlier shells have only the section slot and keep their default glyph.
  slots.inject('settings.section.icon', () => slots.register({
    name: 'settings.section.icon', id: 'guga',
  }, Emblem))

  // Cordis 4.0 resolves directoryFor() in the caller's scope. The legacy
  // directory reads remote.session there even before the first selection.
  // Cordis 4.3 normalizes the dotted name to remote:session.
  ctx.inject(['slots', 'modelDirectories', 'sessions', 'remote', 'remote.session', 'locale'], scope => {
    const slots = scope.get('slots') as SlotCore & {
      inject(slot: 'conversation.input.model' | 'conversation.input.overlay', mount: () => () => void): void
    }
    const sessions = scope.get('sessions') as unknown as ISessions
    slots.inject('conversation.input.overlay', () => slots.register({
      name: 'conversation.input.overlay', id: 'guga-prediction',
      inject(sessionId) {
        const id = sessionId as Parameters<typeof scope.modelDirectories.directoryFor>[0]
        return { directory: scope.modelDirectories.directoryFor(id).store }
      },
    }, PredictionOverlay))
    slots.inject('conversation.input.model', () => mountModelOverride(slots, () => slots.register({
      name: 'conversation.input.model',
      priority: -10,
      inject(sessionId) {
        // The session slot carries the same id as the resolver, typed generically by SlotCore.
        const id = sessionId as Parameters<typeof scope.modelDirectories.directoryFor>[0]
        const address = sessions.subagentAddress(id)
        const available = address === undefined || (address.mode === 'continuable'
          && typeof scope.get('remote.subagents')?.selectModelByUser === 'function')
        const directory = scope.modelDirectories.directoryFor(id)
        return {
          available,
          directory: directory.store,
          resolveText: text => scope.locale.resolveText?.(text) ?? '',
          async load(refreshNative) {
            if (!available) return
            if (refreshNative && typeof scope.modelDirectories.refreshCatalog === 'function') {
              await scope.modelDirectories.refreshCatalog()
            } else await directory.load()
          },
          select: (selection: Parameters<typeof directory.select>[0]) =>
            available ? directory.select(selection) : Promise.resolve(undefined),
        }
      },
    }, ModelMenu)))
  })
}
