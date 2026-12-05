import type { Context } from '@deepseek-ai/cordis';
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment';
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment/types';
import { type Fetch } from './gateway.ts';
import { type ImageOptions } from './image-rules.ts';
import { type PricingRoute } from './pricing.ts';
export declare function generateImage(fetcher: Fetch, baseURL: string, key: string, routes: readonly PricingRoute[], attachments: Pick<AttachmentStore, 'saveImage'>, id: string, prompt: string, signal: AbortSignal, options?: ImageOptions, onResponse?: (requestId: string) => void): Promise<{
    model: string;
    group: string;
    attachment: ImageAttachmentRef;
    requestId: string | undefined;
    url?: undefined;
} | {
    model: string;
    group: string;
    url: string;
    requestId: string | undefined;
    attachment?: undefined;
}>;
export declare function registerImageTool(ctx: Context, baseURL: string, key: () => Promise<string | undefined>, catalog: (key: string) => Promise<PricingRoute[]>, connected: () => boolean): void;
