import type { ReactNode } from 'react';
import { type Pass } from '../protocol.ts';
export declare function Heading({ english, title, children }: {
    english: string;
    title: string;
    children?: ReactNode;
}): import("react").JSX.Element;
export declare function Emblem({ size }: {
    size?: number;
}): import("react").JSX.Element;
export declare function Metrics({ items, large }: {
    items: [string, string][];
    large?: boolean;
}): import("react").JSX.Element;
export declare const valueMoney: (value?: number) => string;
export declare const valueNumber: (value?: number) => string;
export declare function PassStrip({ pass }: {
    pass: Pass;
}): import("react").JSX.Element;
