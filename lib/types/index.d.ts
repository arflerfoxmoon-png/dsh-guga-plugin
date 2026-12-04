import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
export declare const name = "guga";
export declare const inject: string[];
export declare const Config: z<Schemastery.ObjectS<NoInfer<{
    baseURL: z<string, string, "defined">;
}>>, Schemastery.ObjectT<NoInfer<{
    baseURL: z<string, string, "defined">;
}>>, "plain">;
export interface Options {
    baseURL: string;
}
export declare function apply(ctx: Context, config: Options): void;
