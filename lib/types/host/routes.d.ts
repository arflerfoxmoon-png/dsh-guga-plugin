import type { Context } from '@deepseek-ai/cordis';
import type { Status } from '../protocol.ts';
import type { Account } from './account.ts';
export declare function registerRoutes(ctx: Context, account: Account, status: () => Promise<Status>): void;
