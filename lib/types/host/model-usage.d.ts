import { type ModelUsage } from '../protocol.ts';
export declare function accountPartition(site: string, token: string, userId: unknown): string;
type Session = {
    header: {
        origin?: string;
    };
    isOwnSeq?(seq: number): boolean;
};
type Event = {
    type: string;
    seq: number;
    data: unknown;
    sourceEventSeqs?: readonly number[];
};
export declare class ModelHistory {
    private readonly dir;
    private pending;
    private readonly cache;
    private readonly accounts;
    constructor(dir: string);
    observe(session: Session, event: Event, account?: string): void;
    snapshot(account?: string): Promise<ModelUsage>;
    private file;
    private load;
}
export {};
