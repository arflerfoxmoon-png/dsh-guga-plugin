import { setTimeout as wait } from 'node:timers/promises';
import type { DeviceCode } from '../protocol.ts';
import { type Fetch } from './gateway.ts';
interface AccountOptions {
    baseURL: string;
    fetcher: Fetch;
    readKey(): Promise<string | undefined>;
    saveKey(key: string): Promise<void>;
    deleteKey(): Promise<void>;
    onChange(connected: boolean): void;
    open(url: string): Promise<void>;
    wait?: typeof wait;
}
export declare function readWallet(fetcher: Fetch, baseURL: string, key: string, signal?: AbortSignal): Promise<Record<string, unknown>>;
export declare function affiliateURL(input: string, baseURL: string, affiliate?: string): string;
export declare function openInSystemBrowser(address: string): Promise<void>;
export declare class Account {
    private readonly options;
    private device?;
    private generation;
    private writes;
    private credentialBlocked;
    authError?: string;
    username?: string;
    constructor(options: AccountOptions);
    key(): Promise<string | undefined>;
    get pending(): DeviceCode | undefined;
    cancel(): void;
    start(affiliate?: string): Promise<DeviceCode>;
    reopen(): Promise<void>;
    console(): Promise<void>;
    manual(raw: string): Promise<void>;
    logout(): Promise<void>;
    private queue;
    private accept;
    private poll;
}
export {};
