import type { Context } from '@deepseek-ai/cordis';
declare module '@deepseek-ai/dsh-llm' {
    interface LlmRequestPurposeMap {
        'guga-prediction': true;
    }
}
type Route = {
    provider: string;
    model: string;
};
export interface Agent {
    status: string;
    model: {
        current(): Route | undefined;
    };
    session: {
        id: string;
        header: {
            origin?: string;
        };
        seq: number;
        eventAt(seq: number): {
            type: string;
            data: unknown;
            time: number;
        } | undefined;
        isOwnSeq?(seq: number): boolean;
    };
}
export declare function lastExchange(agent: Agent, expected: Route): {
    end: number;
    user: string;
    answer: string;
} | undefined;
export declare function suggestion(raw: string): string;
export declare class Predictions {
    private llm;
    private lookup;
    private enabled;
    private disposed;
    private ready;
    private readonly path;
    private readonly attempts;
    private readonly active;
    constructor(dir: string, llm: Pick<Context['llm'], 'prepareCall'>, lookup: (id: string) => Agent | undefined);
    isEnabled(): Promise<boolean>;
    enable(value: boolean): Promise<void>;
    private cancel;
    dispose(): void;
    predict(input: unknown, disconnected: AbortSignal): Promise<string>;
}
export {};
