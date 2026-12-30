export type Fetch = typeof fetch;
export declare function object(value: unknown): Record<string, unknown>;
export declare const array: (value: unknown) => unknown[];
export declare const str: (value: unknown) => string;
export declare function numeric(value: unknown): number | undefined;
export declare const strings: (value: unknown) => string[];
export declare class GatewayError extends Error {
    readonly status: number;
    readonly retryAfterMs?: number | undefined;
    readonly kind?: "network" | "timeout" | "invalid" | undefined;
    constructor(status: number, message?: string, retryAfterMs?: number | undefined, kind?: "network" | "timeout" | "invalid" | undefined);
}
export declare function isWebURL(url: URL): boolean;
export declare function endpoint(input: string): string;
export declare function requestJSON(fetcher: Fetch, baseURL: string, path: string, options?: {
    key?: string;
    body?: unknown;
    signal?: AbortSignal;
    allowError?: boolean;
    timeoutMs?: number;
}): Promise<Record<string, unknown>>;
export declare function payload(json: Record<string, unknown>): Record<string, unknown>;
export declare function ttl<K, V>(lifetime: number, read: (key: K) => Promise<V>, changed?: (value: V | undefined, previous: V | undefined, key: K) => void): {
    peek(key: K): V | undefined;
    refresh(key: K): Promise<V>;
    get(key: K): Promise<V>;
    invalidate(key: K): void;
    clear(): void;
};
