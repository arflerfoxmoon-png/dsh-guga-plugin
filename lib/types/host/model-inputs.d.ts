import { type Input, type ModelMeta } from '../protocol.ts';
export declare function inputModelId(name: string): string;
export declare function readInputs(row: Record<string, unknown>): Input[] | undefined;
type InputInfo = Pick<ModelMeta, 'input' | 'inputSource'>;
export declare function resolveInputs(name: string, tags: string[], reported?: ModelMeta, configured?: ModelMeta, ui?: ModelMeta, cached?: Input[]): InputInfo;
export {};
