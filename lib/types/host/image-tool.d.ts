import type { Context } from '@deepseek-ai/cordis';
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment';
import type { FileAttachmentRef, ImageAttachmentRef } from '@deepseek-ai/dsh-attachment/types';
import { type Fetch } from './gateway.ts';
import { downloadImage } from './image-download.ts';
import { type ImageOptions } from './image-rules.ts';
import { type PricingRoute } from './pricing.ts';
type ReferenceImage = {
    data: Uint8Array;
    mediaType: 'image/png' | 'image/jpeg' | 'image/webp';
};
type ImageStore = Pick<AttachmentStore, 'saveImage' | 'saveFile'>;
export declare function generateImage(fetcher: Fetch, baseURL: string, key: string, routes: readonly PricingRoute[], attachments: ImageStore, id: string, prompt: string, signal: AbortSignal, options?: ImageOptions, onResponse?: (requestId: string) => void, getImage?: typeof downloadImage, references?: readonly ReferenceImage[]): Promise<{
    attachment: ImageAttachmentRef;
    original?: undefined;
    message?: undefined;
    model: string;
    group: string;
    requestId: string | undefined;
} | {
    attachment: ImageAttachmentRef | undefined;
    original: FileAttachmentRef;
    message: string | undefined;
    model: string;
    group: string;
    requestId: string | undefined;
} | {
    attachment: ImageAttachmentRef;
    message: string;
    original?: undefined;
    model: string;
    group: string;
    requestId: string | undefined;
}>;
export declare function registerImageTool(ctx: Context, baseURL: string, key: () => Promise<string | undefined>, catalog: (key: string) => Promise<PricingRoute[]>, track: (dispose: () => void) => void): void;
export {};
