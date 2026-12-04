import type { ReactNode } from 'react';
import type { Status } from '../protocol.ts';
import './guga.css';
export declare function AccountPanel({ status, controls }: {
    status: Status;
    controls?: ReactNode;
}): import("react").JSX.Element;
export declare function GugaSection({ status, controls }: {
    status: Status;
    controls?: ReactNode;
}): import("react").JSX.Element;
