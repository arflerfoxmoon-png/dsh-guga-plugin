import type { ModelMeta } from '../protocol.ts';
import type { PricingRoute } from './pricing.ts';
export declare class ContextWindows {
    private readonly site;
    private readonly file;
    private entries;
    readonly ready: Promise<void>;
    private writing;
    constructor(dir: string, site: string);
    private id;
    private restore;
    get(key: string, route: string): ModelMeta | undefined;
    get settled(): Promise<void>;
    replace(key: string, routes: PricingRoute[]): Promise<void>;
}
