import type { UpdateState } from '../protocol.ts';
export interface Manager {
    installBundle(path: string, options: {
        expected: {
            name: string;
            version: string;
        };
    }): Promise<{
        application: string;
        changed: boolean;
    }>;
}
export declare function newer(version: string, current: string): boolean;
export declare class Updates {
    private dir;
    private manager;
    private fetcher;
    readonly state: UpdateState;
    private active?;
    private stopped;
    private readonly preference;
    private readonly ready;
    constructor(dir: string, current: string, manager: Manager, fetcher?: typeof fetch);
    snapshot(): Promise<{
        current: string;
        enabled: boolean;
        supported?: boolean;
        available?: string;
        installed?: string;
        message?: string;
    }>;
    start(): () => void;
    enable(value: boolean): Promise<void>;
    run(mode: 'check' | 'auto' | 'install'): Promise<void>;
    private perform;
}
