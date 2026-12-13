import type { SlotCore } from '@deepseek-ai/dsh-client-ui-slots';
export declare function mountModelOverride(slots: Pick<SlotCore, 'entries' | 'subscribe'>, mount: () => () => void): () => void;
