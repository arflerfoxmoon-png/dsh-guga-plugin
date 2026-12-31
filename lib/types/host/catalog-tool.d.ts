import type { Context } from '@deepseek-ai/cordis';
import type { PricingRoute } from './pricing.ts';
type Search = {
    group?: string;
    model?: string;
    kind?: 'chat' | 'image' | 'video';
    offset?: number;
};
export declare function catalogPage(routes: readonly PricingRoute[], search: Search): {
    provider: string;
    total: number;
    groups: {
        group: string;
        ratio?: number;
        models: number;
        imageModels: number;
    }[];
    nextOffset: number | undefined;
    models?: undefined;
} | {
    provider: string;
    total: number;
    nextOffset: number | undefined;
    models: {
        id: string;
        name: string;
        group: string;
        kind: string;
        groupRatio: number | undefined;
        pricing: import("./pricing.ts").RoutePricing;
        advertisedRate: string;
        groupDescription: string | undefined;
        image: {
            readonly count: 1;
            readonly promptMaxCharacters: 8000;
            readonly input: string[];
            readonly funding: "wallet";
            readonly referenceImages: boolean;
            readonly editing: boolean;
            readonly maxReferences: 0 | 1 | 6 | 10;
            readonly referenceTool: "guga_image_references" | undefined;
            readonly endpoints: {
                readonly generate: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent";
                readonly edit: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent" | "/v1/images/edits" | undefined;
            };
            readonly testing?: boolean | undefined;
            readonly tool: "guga_generate_image";
            readonly statusTool: "guga_image_status";
            readonly protocol: import("./pricing.ts").ImageWire;
        } | {
            sizes: string[];
            defaultSize: string;
            defaultAspectRatio: string;
            aspectRatios: string[];
            referenceMode: string;
            count: 1;
            promptMaxCharacters: 8000;
            input: string[];
            funding: "wallet";
            referenceImages: boolean;
            editing: boolean;
            maxReferences: 0 | 1 | 6 | 10;
            referenceTool: "guga_image_references" | undefined;
            endpoints: {
                readonly generate: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent";
                readonly edit: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent" | "/v1/images/edits" | undefined;
            };
            testing?: boolean | undefined;
            tool: "guga_generate_image";
            statusTool: "guga_image_status";
            protocol: import("./pricing.ts").ImageWire;
        } | {
            sizes: string[];
            defaultSize: string;
            aspectRatios: string[];
            defaultAspectRatio: string;
            count: 1;
            promptMaxCharacters: 8000;
            input: string[];
            funding: "wallet";
            referenceImages: boolean;
            editing: boolean;
            maxReferences: 0 | 1 | 6 | 10;
            referenceTool: "guga_image_references" | undefined;
            endpoints: {
                readonly generate: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent";
                readonly edit: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent" | "/v1/images/edits" | undefined;
            };
            testing?: boolean | undefined;
            tool: "guga_generate_image";
            statusTool: "guga_image_status";
            protocol: import("./pricing.ts").ImageWire;
        } | {
            promptStyle: string;
            negativePrompt: boolean;
            sizes: string[];
            aspectRatios: string[];
            defaultSize: string;
            count: 1;
            promptMaxCharacters: 8000;
            input: string[];
            funding: "wallet";
            referenceImages: boolean;
            editing: boolean;
            maxReferences: 0 | 1 | 6 | 10;
            referenceTool: "guga_image_references" | undefined;
            endpoints: {
                readonly generate: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent";
                readonly edit: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent" | "/v1/images/edits" | undefined;
            };
            testing?: boolean | undefined;
            tool: "guga_generate_image";
            statusTool: "guga_image_status";
            protocol: import("./pricing.ts").ImageWire;
        } | {
            geometry?: string | undefined;
            sizes: string[];
            aspectRatios: string[];
            defaultSize: string;
            count: 1;
            promptMaxCharacters: 8000;
            input: string[];
            funding: "wallet";
            referenceImages: boolean;
            editing: boolean;
            maxReferences: 0 | 1 | 6 | 10;
            referenceTool: "guga_image_references" | undefined;
            endpoints: {
                readonly generate: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent";
                readonly edit: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent" | "/v1/images/edits" | undefined;
            };
            testing?: boolean | undefined;
            tool: "guga_generate_image";
            statusTool: "guga_image_status";
            protocol: import("./pricing.ts").ImageWire;
        } | {
            sizes: ("1024x1024" | "1536x1024" | "1024x1536")[];
            aspectRatios: string[];
            sizeByAspectRatio: {
                readonly '1:1': "1024x1024";
                readonly '3:2': "1536x1024";
                readonly '2:3': "1024x1536";
            };
            defaultSize: "1024x1024";
            count: 1;
            promptMaxCharacters: 8000;
            input: string[];
            funding: "wallet";
            referenceImages: boolean;
            editing: boolean;
            maxReferences: 0 | 1 | 6 | 10;
            referenceTool: "guga_image_references" | undefined;
            endpoints: {
                readonly generate: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent";
                readonly edit: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent" | "/v1/images/edits" | undefined;
            };
            testing?: boolean | undefined;
            tool: "guga_generate_image";
            statusTool: "guga_image_status";
            protocol: import("./pricing.ts").ImageWire;
        } | {
            sizes: string[];
            defaultSize: string;
            count: 1;
            promptMaxCharacters: 8000;
            input: string[];
            funding: "wallet";
            referenceImages: boolean;
            editing: boolean;
            maxReferences: 0 | 1 | 6 | 10;
            referenceTool: "guga_image_references" | undefined;
            endpoints: {
                readonly generate: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent";
                readonly edit: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent" | "/v1/images/edits" | undefined;
            };
            testing?: boolean | undefined;
            tool: "guga_generate_image";
            statusTool: "guga_image_status";
            protocol: import("./pricing.ts").ImageWire;
        } | undefined;
        video: {
            tool: string;
            statusTool: string;
            referenceTool: string;
            requiredImages: number;
            minSeconds: number;
            maxSeconds: number;
            resolutions: string[];
            endpoint: string;
        } | undefined;
        chat: {
            protocol: import("../protocol.ts").Wire;
            inputs: import("../protocol.ts").Input[] | undefined;
            inputSource: "catalog" | "cached" | "tag" | "known" | "override" | undefined;
            contextWindow: number | undefined;
            contextLabel: string | undefined;
            contextSource: "catalog" | "input" | "cached" | "tag" | "known" | "estimate" | "override" | undefined;
            maxInputTokens: number | undefined;
            maxOutputTokens: number | undefined;
            reasoning: string[] | undefined;
            defaultReasoning: string | undefined;
            reasoningSource: "catalog" | "cached" | "known" | "override" | undefined;
            delegation: string;
        } | undefined;
    }[];
    groups?: undefined;
};
export declare function registerCatalogTool(ctx: Context, catalog: () => Promise<PricingRoute[]>, track: (dispose: () => void) => void): void;
export {};
