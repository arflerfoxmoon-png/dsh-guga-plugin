import type { Context } from '@deepseek-ai/cordis'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { SlotCore } from '@deepseek-ai/dsh-client-ui-slots'
import { GugaConnection } from './connection.tsx'
import { mountModelOverride } from './model-compat.ts'
import { ModelMenu } from './model-menu.tsx'
import { DISPLAY_NAME } from '../protocol.ts'

export const inject = ['slots']

export function apply(ctx: Context): void {
  const slots = ctx.get('slots') as Pick<SlotCore, 'register'> & {
    inject(slot: 'settings.section', mount: () => () => void): void
  }
  slots.inject('settings.section', () => slots.register({
    name: 'settings.section', id: 'guga', order: -5, label: DISPLAY_NAME,
  }, GugaConnection))

  ctx.inject(['slots', 'modelDirectories', 'sessions'], scope => {
    const slots = scope.get('slots') as SlotCore & {
      inject(slot: 'conversation.input.model', mount: () => () => void): void
    }
    const sessions = scope.get('sessions') as unknown as ISessions
    slots.inject('conversation.input.model', () => mountModelOverride(slots, () => slots.register({
      name: 'conversation.input.model',
      priority: -10,
      inject(sessionId) {
        // The session slot carries the same id as the resolver, typed generically by SlotCore.
        const id = sessionId as Parameters<typeof scope.modelDirectories.directoryFor>[0]
        const available = sessions.subagentAddress(id) === undefined
        const directory = scope.modelDirectories.directoryFor(id)
        return {
          available,
          directory: directory.store,
          load: () => { if (available) void directory.load().catch(() => {}) },
          select: (selection: Parameters<typeof directory.select>[0]) =>
            available ? directory.select(selection) : Promise.resolve(undefined),
        }
      },
    }, ModelMenu)))
  })
}
