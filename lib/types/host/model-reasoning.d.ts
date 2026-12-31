import type { ModelMeta, Wire } from '../protocol.ts';
export declare function effortList(value: unknown): string[] | undefined;
type Reasoning = Pick<ModelMeta, 'reasoning' | 'defaultReasoning' | 'reasoningSource'>;
export declare function readReasoning(row: Record<string, unknown>): Reasoning;
export declare function supportsEffort(model: string, wire: Wire, effort: string): boolean;
export declare function resolveReasoning(model: string, wire: Wire, reported?: ModelMeta, configured?: ModelMeta, ui?: ModelMeta, cached?: ModelMeta): Reasoning;
export {};
