import type { ModelCatalogModel, ModelProviderGroup } from '@deepseek-ai/dsh-api-session-controller/types';
export type Route = {
    provider: ModelProviderGroup;
    model: ModelCatalogModel;
};
export declare function seriesFor(name: string): string;
export declare function modelTree(routes: Route[]): Map<string, Map<string, Route[]>>;
