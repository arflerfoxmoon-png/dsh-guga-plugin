import type { Context } from '@deepseek-ai/cordis';
import type { PricingRoute } from './pricing.ts';
type Search = {
    group?: string;
    model?: string;
    kind?: 'chat' | 'image';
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
            readonly tool: "guga_generate_image";
            readonly statusTool: "guga_image_status";
            readonly protocol: import("./pricing.ts").ImageWire;
            readonly count: 1;
            readonly promptMaxCharacters: 8000;
            readonly input: string[];
            readonly funding: "wallet";
            readonly referenceImages: boolean;
            readonly editing: boolean;
            readonly maxReferences: 0 | 10 | 6;
            readonly referenceTool: "guga_image_references" | undefined;
            readonly endpoints: {
                readonly generate: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent";
                readonly edit: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent" | "/v1/images/edits" | undefined;
            };
        } | {
            promptStyle: string;
            negativePrompt: boolean;
            sizes: string[];
            aspectRatios: string[];
            defaultSize: string;
            tool: "guga_generate_image";
            statusTool: "guga_image_status";
            protocol: import("./pricing.ts").ImageWire;
            count: 1;
            promptMaxCharacters: 8000;
            input: string[];
            funding: "wallet";
            referenceImages: boolean;
            editing: boolean;
            maxReferences: 0 | 10 | 6;
            referenceTool: "guga_image_references" | undefined;
            endpoints: {
                readonly generate: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent";
                readonly edit: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent" | "/v1/images/edits" | undefined;
            };
        } | {
            geometry?: string | undefined;
            sizes: string[];
            aspectRatios: string[];
            defaultSize: string;
            tool: "guga_generate_image";
            statusTool: "guga_image_status";
            protocol: import("./pricing.ts").ImageWire;
            count: 1;
            promptMaxCharacters: 8000;
            input: string[];
            funding: "wallet";
            referenceImages: boolean;
            editing: boolean;
            maxReferences: 0 | 10 | 6;
            referenceTool: "guga_image_references" | undefined;
            endpoints: {
                readonly generate: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent";
                readonly edit: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent" | "/v1/images/edits" | undefined;
            };
        } | {
            sizes: ("1024x1024" | "1536x1024" | "1024x1536")[];
            aspectRatios: string[];
            sizeByAspectRatio: {
                readonly '1:1': "1024x1024";
                readonly '3:2': "1536x1024";
                readonly '2:3': "1024x1536";
            };
            defaultSize: "1024x1024";
            tool: "guga_generate_image";
            statusTool: "guga_image_status";
            protocol: import("./pricing.ts").ImageWire;
            count: 1;
            promptMaxCharacters: 8000;
            input: string[];
            funding: "wallet";
            referenceImages: boolean;
            editing: boolean;
            maxReferences: 0 | 10 | 6;
            referenceTool: "guga_image_references" | undefined;
            endpoints: {
                readonly generate: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent";
                readonly edit: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent" | "/v1/images/edits" | undefined;
            };
        } | {
            sizes: string[];
            defaultSize: string;
            aspectRatios: string[];
            defaultAspectRatio: string;
            tool: "guga_generate_image";
            statusTool: "guga_image_status";
            protocol: import("./pricing.ts").ImageWire;
            count: 1;
            promptMaxCharacters: 8000;
            input: string[];
            funding: "wallet";
            referenceImages: boolean;
            editing: boolean;
            maxReferences: 0 | 10 | 6;
            referenceTool: "guga_image_references" | undefined;
            endpoints: {
                readonly generate: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent";
                readonly edit: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent" | "/v1/images/edits" | undefined;
            };
        } | {
            sizes: string[];
            defaultSize: string;
            tool: "guga_generate_image";
            statusTool: "guga_image_status";
            protocol: import("./pricing.ts").ImageWire;
            count: 1;
            promptMaxCharacters: 8000;
            input: string[];
            funding: "wallet";
            referenceImages: boolean;
            editing: boolean;
            maxReferences: 0 | 10 | 6;
            referenceTool: "guga_image_references" | undefined;
            endpoints: {
                readonly generate: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent";
                readonly edit: "/v1/chat/completions" | "/v1/images/generations" | "/v1beta/models/{model}:generateContent" | "/v1/images/edits" | undefined;
            };
        } | undefined;
        chat: {
            protocol: import("../protocol.ts").Wire;
            inputs: import("../protocol.ts").Input[] | undefined;
            contextWindow: number | undefined;
            maxOutputTokens: number | undefined;
            reasoning: string[] | undefined;
            delegation: string;
        } | undefined;
    }[];
    groups?: undefined;
};
export declare function registerCatalogTool(ctx: Context, catalog: () => Promise<PricingRoute[]>, track: (dispose: () => void) => void): void;
export {};
