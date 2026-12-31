import { type ModelMeta, type ModelRoute } from '../protocol.ts';
import type { ContextWindows } from './context-windows.ts';
import { type Fetch } from './gateway.ts';
export interface Currency {
    quotaPerUnit: number;
    exchangeRate: number;
    displayType: string;
}
export interface Site {
    currency: Currency;
    announcement?: string;
}
export type RoutePricing = {
    kind: 'per_request';
    usdPerRequest?: number;
} | {
    kind: 'per_million_tokens';
    currency: 'USD';
    input?: number;
    output?: number;
    cacheRead?: number;
    cacheWrite?: number;
} | {
    kind: 'dynamic';
    mode: string;
    expression?: string;
} | {
    kind: 'auto';
    groups: string[];
} | {
    kind: 'unavailable';
};
export type ImageWire = 'openai-image' | 'gemini-image' | 'gemini-chat-image' | 'novelai-image';
export interface PricingRoute extends ModelRoute {
    chatFallback?: boolean;
    groupRef?: string;
    pricing: RoutePricing;
    imageWire?: ImageWire;
    video?: boolean;
}
export declare const defaultCurrency: Currency;
export declare const yuan: (quota: number, currency: Currency) => number;
export declare function parseSite(body: unknown): Site;
export declare function groupRef(value: unknown): string | undefined;
export declare const groupHeaders: (ref?: string) => Record<string, string>;
export declare function parsePricing(body: unknown, currency: Currency, previous?: (id: string) => ModelMeta | undefined): PricingRoute[];
export declare class Catalog {
    windows?: ContextWindows;
    private readonly siteCache;
    private readonly pricingCache;
    constructor(baseURL: string, fetcher: Fetch, lifetime?: number, notify?: () => void);
    site(): Promise<Site>;
    currency(): Promise<Currency>;
    cachedRoutes(key?: string): PricingRoute[];
    cachedCaps(key: string, id: string): Promise<ModelMeta | undefined>;
    invalidate(key: string): void;
    refresh(key: string): Promise<PricingRoute[]>;
    routes(key?: string): Promise<PricingRoute[]>;
    clear(logout?: boolean): void;
}
