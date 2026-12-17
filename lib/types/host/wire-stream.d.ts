import { LlmError, type StreamChunk } from '@deepseek-ai/dsh-llm';
import type { Wire } from '../protocol.ts';
type Event = {
    event: string;
    data: string;
};
export declare function events(response: Response, signal?: AbortSignal): AsyncGenerator<Event>;
export declare class RoutingGroupError extends LlmError {
    constructor(status: number);
}
export declare function failure(status?: number, detail?: string, retry?: string | null): LlmError;
export declare function checkResponse(response: Response): Promise<void>;
export declare function parseStream(response: Response, wire: Wire, model: string, signal?: AbortSignal): AsyncGenerator<StreamChunk>;
export {};
