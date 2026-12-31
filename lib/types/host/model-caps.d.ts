import { type Input, type ModelMeta, type Wire } from '../protocol.ts';
export declare function positiveInteger(value: unknown): number | undefined;
export declare function readMeta(value: unknown): ModelMeta;
type WindowInfo = Required<Pick<ModelMeta, 'contextWindow' | 'contextSource'>>;
export declare function windowLabel({ contextWindow, contextSource }: ModelMeta): string | undefined;
export declare function modelCaps(name: string, tags: string[], reported?: ModelMeta, configured?: ModelMeta, ui?: ModelMeta, cached?: number, cachedInputs?: Input[]): ModelMeta & WindowInfo;
export declare function wireFor(model: string, declared?: unknown, supported?: unknown): Wire;
export {};
