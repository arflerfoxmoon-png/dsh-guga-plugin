import { type ModelMeta, type Wire } from '../protocol.ts';
export declare function positiveInteger(value: unknown): number | undefined;
export declare function readMeta(value: unknown): ModelMeta;
export declare function modelCaps(name: string, tags: string[], reported?: ModelMeta, configured?: ModelMeta, ui?: ModelMeta): ModelMeta;
export declare function wireFor(model: string, declared?: unknown, supported?: unknown): Wire;
