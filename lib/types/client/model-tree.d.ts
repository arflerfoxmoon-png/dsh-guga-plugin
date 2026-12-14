import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client';
type ModelProviderGroup = ReturnType<ModelSelectInjected['directory']['getSnapshot']>['groups'][number];
type ModelCatalogModel = ModelProviderGroup['models'][number];
export type Route = {
    provider: ModelProviderGroup;
    model: ModelCatalogModel;
};
export declare function seriesFor(name: string): string;
export declare function modelTree(routes: Route[]): Map<string, Map<string, Route[]>>;
export {};
