import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client';
import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client';
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-store';
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client';
import type { InputState } from '@deepseek-ai/dsh-client-ui-conversation/client';
type Props = PropsRuntime<'conversation.input.overlay'> & {
    useSession?: SnapshotSelectorHook<SessionSnapshot>;
    directory: Pick<ModelSelectInjected['directory'], 'getSnapshot' | 'subscribe'>;
};
export declare function publishPrediction(value: boolean): void;
export declare function emptyRevision(s: InputState): number;
export declare function submissionsSettled(s: {
    inbox?: {
        hasUnsettled: boolean;
    };
    pendingSubmissions?: readonly unknown[];
}): boolean;
export declare function PredictionOverlay(props: Props): import("react").JSX.Element | null;
export {};
