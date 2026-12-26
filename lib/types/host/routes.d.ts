import type { Context } from '@deepseek-ai/cordis';
import type { Status } from '../protocol.ts';
import type { Account } from './account.ts';
import type { Updates } from './updates.ts';
export declare function registerRoutes(ctx: Context, account: Account, status: (refreshWallet?: boolean) => Promise<Status>, getUpdates: () => Updates | undefined, refreshModels: () => Promise<void>): void;
