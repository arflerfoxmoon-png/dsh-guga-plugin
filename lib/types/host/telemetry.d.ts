import { type Logs, type Usage, type Wallet } from '../protocol.ts';
import { type Currency } from './pricing.ts';
export declare function dateText(value: unknown, dateOnly?: boolean): string;
export declare function walletOf(data: Record<string, unknown>, currency: Currency): Wallet;
export declare function usageOf(row: Record<string, unknown>, currency: Currency): Usage;
export declare function logsOf(data: Record<string, unknown>, currency: Currency, page: number, pageSize: number): Logs;
