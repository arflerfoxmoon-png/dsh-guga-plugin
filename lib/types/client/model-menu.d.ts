import { type ComponentType, type ReactNode } from 'react';
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client';
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-store';
import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client';
import './guga.css';
type PickerProps = Pick<ModelSelectInjected, 'select'> & {
    locked: boolean;
    available: boolean;
    directory: Pick<ModelSelectInjected['directory'], 'getSnapshot' | 'subscribe'>;
    load: (refreshNative: boolean) => void | Promise<void>;
    resolveText?: ModelSelectInjected['resolveText'];
    useSession?: SnapshotSelectorHook<SessionSnapshot>;
    useDocumentPortal?: () => ComponentType<{
        children?: ReactNode;
    }>;
};
export declare function ModelMenu(props: PickerProps): import("react").JSX.Element;
export {};
