export declare const maxImageBytes: number;
export declare function isPublicImageAddress(address: string): boolean;
export declare function imageURL(value: string): URL | undefined;
export declare function downloadImage(url: URL, signal: AbortSignal): Promise<Buffer>;
