import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { SlotCore } from '@deepseek-ai/dsh-client-ui-slots'
import { GugaConnection } from './connection.tsx'
import { DISPLAY_NAME } from '../protocol.ts'

export const inject = ['slots']

export function apply(ctx: Context): void {
  const slots = ctx.get('slots') as Pick<SlotCore, 'register'> & {
    inject(slot: 'settings.section', mount: () => () => void): void
  }
  slots.inject('settings.section', () => slots.register({
    name: 'settings.section', id: 'guga', order: -5, label: DISPLAY_NAME,
  }, GugaConnection))
}
