import type { PricingRoute } from './pricing.ts';
export declare const imagePromptLimit = 8000;
export declare function imageRules(route: PricingRoute): {
    readonly tool: "guga_generate_image";
    readonly statusTool: "guga_image_status";
    readonly protocol: import("./pricing.ts").ImageWire;
    readonly count: 1;
    readonly promptMaxCharacters: 8000;
    readonly input: "text";
    readonly funding: "wallet";
    readonly referenceImages: false;
    readonly editing: false;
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
    input: "text";
    funding: "wallet";
    referenceImages: false;
    editing: false;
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
    input: "text";
    funding: "wallet";
    referenceImages: false;
    editing: false;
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
    input: "text";
    funding: "wallet";
    referenceImages: false;
    editing: false;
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
    input: "text";
    funding: "wallet";
    referenceImages: false;
    editing: false;
} | {
    sizes: string[];
    defaultSize: string;
    tool: "guga_generate_image";
    statusTool: "guga_image_status";
    protocol: import("./pricing.ts").ImageWire;
    count: 1;
    promptMaxCharacters: 8000;
    input: "text";
    funding: "wallet";
    referenceImages: false;
    editing: false;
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
