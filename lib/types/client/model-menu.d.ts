import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client';
import './guga.css';
type PickerProps = Pick<ModelSelectInjected, 'load' | 'select'> & {
    locked: boolean;
    available: boolean;
    directory: Pick<ModelSelectInjected['directory'], 'getSnapshot' | 'subscribe'>;
};
export declare function ModelMenu({ locked, available, directory, load, select }: PickerProps): import("react").JSX.Element | null;
export {};
