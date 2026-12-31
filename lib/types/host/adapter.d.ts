import type { AttachmentStore } from '@deepseek-ai/dsh-attachment';
import { LlmAdapter, type GenerateOptions, type LlmResolvedModelInfo, type StreamChunk } from '@deepseek-ai/dsh-llm';
import { type ModelMeta, type Wire } from '../protocol.ts';
import type { Fetch } from './gateway.ts';
import { type PricingRoute } from './pricing.ts';
export declare const GUGA_FILE_GUIDANCE = "Tokens prefixed with @ are paths the user explicitly referenced. Relative paths resolve from the workspace root; absolute paths identify files or directories on the host. A trailing slash marks a directory: list it when its contents matter. Anything else is a file: use the read tool when its contents are needed, and do not claim to have inspected it before reading. @\"...\" quotes a path containing spaces.";
export declare function applyGeminiGuard(json: string, model: string, enabled: boolean): string;
export declare function postRelay(fetcher: Fetch, url: string, headers: Record<string, string>, json: string, signal?: AbortSignal): Promise<Response>;
export declare function wirePath(wire: Wire, model: string): string;
interface Dependencies {
    key(): Promise<string | undefined>;
    routes(key?: string): Promise<PricingRoute[]>;
    refreshRoutes?(key: string): Promise<PricingRoute[]>;
    cachedRoutes(key?: string): PricingRoute[];
    cachedCaps?(key: string, id: string): Promise<ModelMeta | undefined>;
    legacyCatalog?: boolean;
    endpoint(): string;
    disabled(): readonly string[];
    meta(model: string): {
        config?: ModelMeta;
        ui?: ModelMeta;
    };
    antiDegrade(): boolean;
    attachments(): Pick<AttachmentStore, 'readImageRequest' | 'readImage'> | undefined;
    fetcher: Fetch;
}
export declare class GugaAdapter extends LlmAdapter {
    private readonly deps;
    constructor(deps: Dependencies);
    providerInfo(provider: string): {
        id: string;
        name: string;
    };
    private modelInfo;
    listModels(provider: string): Promise<LlmResolvedModelInfo[]>;
    resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo>;
    stream(options: GenerateOptions): AsyncGenerator<StreamChunk>;
}
export {};
