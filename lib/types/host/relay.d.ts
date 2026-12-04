import type { EndpointState, Latencies, Probe } from '../protocol.ts';
import { type Fetch } from './gateway.ts';
export declare function relayEndpoint(state: EndpointState): string;
export declare function ping(fetcher: Fetch, state: EndpointState): Promise<Latencies>;
export declare function probe(fetcher: Fetch, baseURL: string, key: string, model: string, ref?: string): Promise<Probe>;
