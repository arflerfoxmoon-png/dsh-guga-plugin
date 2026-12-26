import type { ReactNode } from 'react';
import type { Status } from '../protocol.ts';
import './guga.css';
type PanelProps = {
    status: Status;
    controls?: ReactNode;
    refreshWallet?: ReactNode;
};
export declare function AccountPanel({ status, controls, refreshWallet }: PanelProps): import("react").JSX.Element;
export declare function GugaSection({ status, controls, refreshWallet }: PanelProps): import("react").JSX.Element;
export {};
