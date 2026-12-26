import type { Status, Wallet } from '../protocol.ts';
import { type Fetch } from './gateway.ts';
import { type Currency } from './pricing.ts';
type Balance = Pick<Status, 'wallet' | 'accountError'>;
type CurrencyReader = () => Promise<Currency>;
export declare function readWallet(fetcher: Fetch, baseURL: string, key: string, options?: {
    currency?: CurrencyReader;
    allowSummary?: boolean;
    signal?: AbortSignal;
}): Promise<Wallet>;
export declare class AccountWallet {
    private readonly fetcher;
    private readonly baseURL;
    private entry?;
    constructor(fetcher: Fetch, baseURL: string);
    authorize(key: string, user: Record<string, unknown>): void;
    clear(): void;
    peek(key: string): Balance;
    read(key: string, currency: CurrencyReader, invalidate: () => void): Promise<Balance>;
    private load;
}
export {};
