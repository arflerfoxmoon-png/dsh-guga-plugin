import type { PricingRoute } from './pricing.ts';
export declare const imagePromptLimit = 8000;
export declare const referenceMaxBytes: number;
export declare function isKrea(model: string): boolean;
export declare function imageReferenceLimit(route: PricingRoute): 0 | 1 | 10 | 6;
export declare function imageRules(route: PricingRoute): {
    readonly count: 1;
    readonly promptMaxCharacters: 8000;
    readonly input: string[];
    readonly funding: "wallet";
    readonly referenceImages: boolean;
    readonly editing: boolean;
    readonly maxReferences: 0 | 1 | 10 | 6;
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
    maxReferences: 0 | 1 | 10 | 6;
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
    maxReferences: 0 | 1 | 10 | 6;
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
    maxReferences: 0 | 1 | 10 | 6;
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
    maxReferences: 0 | 1 | 10 | 6;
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
    maxReferences: 0 | 1 | 10 | 6;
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
    maxReferences: 0 | 1 | 10 | 6;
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
export type ImageOptions = {
    size?: string;
    aspect_ratio?: string;
    negative_prompt?: string;
};
export declare function imageSettings(route: PricingRoute, options: ImageOptions): {
    size: "1024x1024" | "1536x1024" | "1024x1536";
    ratio: string;
    canvas: boolean;
} | {
    size: string | undefined;
    ratio: string | undefined;
    canvas?: undefined;
};
export declare function novelDimensions(size?: string, ratio?: string): number[];
