import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client';
import { type ModelUsage } from '../protocol.ts';
type ModelProviderGroup = ReturnType<ModelSelectInjected['directory']['getSnapshot']>['groups'][number];
export declare function seriesFor(name: string): string;
export type Source = 'guga' | 'official' | 'custom';
export declare const sources: Record<Source, string>;
export declare function sourceOf(id: string): Source;
export declare function indexRoutes(groups: readonly ModelProviderGroup[], resolveText?: ModelSelectInjected['resolveText']): {
    id: string;
    section: string;
    group: string;
    provider: import("@deepseek-ai/dsh-api-settings-controller/types").ModelProviderGroup;
    model: import("@deepseek-ai/dsh-api-settings-controller/types").ModelCatalogModel;
    badge: string;
    capacity: string | undefined;
    rate: string;
    name: string;
    label: string;
    series: string;
    source: Source;
    search: string;
    title: string;
}[];
export type Choice = ReturnType<typeof indexRoutes>[number];
export declare function routeTitle(row: Choice): string;
type Section = {
    key: string;
    name: string;
    source: Source;
    series: string;
    rows: Choice[];
    uses: number;
    capacity?: string;
};
export declare function matchingModels(routes: Choice[], query: string, usage?: ModelUsage): {
    sections: Section[];
    counts: {
        guga: number;
        official: number;
        custom: number;
    };
};
export declare function categoriesFor(sections: Section[]): [string, {
    count: number;
    uses: number;
}][];
export {};
