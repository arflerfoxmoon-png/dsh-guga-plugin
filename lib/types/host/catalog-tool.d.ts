import type { Context } from '@deepseek-ai/cordis';
import type { PricingRoute } from './pricing.ts';
type Search = {
    group?: string;
    model?: string;
    kind?: 'chat' | 'image';
    offset?: number;
};
export declare function catalogPage(routes: readonly PricingRoute[], search: Search): {
    provider: string;
    total: number;
    groups: {
        group: string;
        ratio?: number;
        models: number;
        imageModels: number;
    }[];
    nextOffset: number | undefined;
    models?: undefined;
} | {
    provider: string;
    total: number;
    nextOffset: number | undefined;
    models: {
        id: string;
        name: string;
        group: string;
        kind: string;
        groupRatio: number | undefined;
        pricing: import("./pricing.ts").RoutePricing;
    }[];
    groups?: undefined;
};
export declare function registerCatalogTool(ctx: Context, catalog: () => Promise<PricingRoute[]>, connected: () => boolean): void;
export {};
