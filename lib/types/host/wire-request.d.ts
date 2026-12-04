import type { AttachmentStore } from '@deepseek-ai/dsh-attachment';
import { type ContentBlock, type GenerateOptions } from '@deepseek-ai/dsh-llm';
import { type Wire } from '../protocol.ts';
type Json = Record<string, unknown>;
type Image = {
    data: string;
    mediaType: string;
};
type Item = {
    block: ContentBlock;
    image?: Image;
    native: Json;
};
type Turn = {
    role: 'user' | 'assistant' | 'tool';
    items: Item[];
    callId?: string;
    isError?: boolean;
};
type Options = {
    request: GenerateOptions;
    turns: Turn[];
    system?: string;
    affinity?: string;
    model: string;
};
export declare const sessionKey: (sessionId?: string) => string | undefined;
export declare function prepare(request: GenerateOptions, wire: Wire, attachments?: Pick<AttachmentStore, 'readImageRequest' | 'readImage'>): Promise<Options>;
export declare const serialize: (wire: Wire, options: Options) => Json;
export {};
