// Connectors handle authentication and (where genuinely supported)
// discovery of the customer's existing subscriptions. Endpoint semantics
// live in adapters, not here. Credentials are only ever added here, after
// the adapter has built the request.

import { UpstreamRequest } from '../adapters/mapping';
import { loadConfig } from '../config';
import { sendHttp } from '../net/http';

export type Marketplace = 'mock' | 'rapidapi' | 'zyla' | 'apimarket';

export interface DiscoveredSubscription {
  template: string;
  name: string;
  supplier: string;
  failureDomain: string;
  method: 'GET' | 'POST';
  path: string;
  costMicros: number | null;
}

export interface ConnectorInfo {
  marketplace: Marketplace;
  label: string;
  /** Whether connections can be created at all in this build. */
  available: boolean;
  availabilityNote: string;
  discovery: 'supported' | 'unsupported' | 'unknown';
  discoveryNote: string;
  liveDispatch: boolean;
}

export interface Connector {
  info(): ConnectorInfo;
  validateCredential(secret: string, authConfig: Record<string, string>): Promise<'active' | 'invalid' | 'unverified'>;
  listSubscriptions?(secret: string): Promise<DiscoveredSubscription[]>;
  buildAuthHeaders(secret: string, authConfig: Record<string, string>, req: UpstreamRequest): Record<string, string>;
  canDispatch(): boolean;
}

class MockConnector implements Connector {
  info(): ConnectorInfo {
    const enabled = Boolean(loadConfig().mockUpstreamUrl);
    return {
      marketplace: 'mock',
      label: 'Mock marketplace (development)',
      available: enabled,
      availabilityNote: enabled
        ? 'Synthetic upstreams for local development and tests. No real data.'
        : 'Disabled: ARK3_MOCK_UPSTREAM_URL is not set.',
      discovery: 'supported',
      discoveryNote: 'The mock marketplace lists the synthetic subscriptions held by the key.',
      liveDispatch: enabled,
    };
  }
  private origin() {
    const origin = loadConfig().mockUpstreamUrl;
    if (!origin) throw new Error('mock marketplace disabled');
    return origin;
  }
  async validateCredential(secret: string) {
    const res = await sendHttp({ method: 'GET', url: `${this.origin()}/__whoami`, headers: { 'x-mock-key': secret } }, 2000);
    if (res.status === 200) return 'active' as const;
    if (res.status === 401) return 'invalid' as const;
    return 'unverified' as const;
  }
  async listSubscriptions(secret: string) {
    const res = await sendHttp({ method: 'GET', url: `${this.origin()}/__subscriptions`, headers: { 'x-mock-key': secret } }, 3000);
    if (res.status !== 200) throw new Error(`discovery failed (HTTP ${res.status})`);
    return ((res.json as any)?.subscriptions ?? []) as DiscoveredSubscription[];
  }
  buildAuthHeaders(secret: string) {
    return { 'x-mock-key': secret };
  }
  canDispatch() {
    return Boolean(loadConfig().mockUpstreamUrl);
  }
}

class RapidApiConnector implements Connector {
  info(): ConnectorInfo {
    const live = loadConfig().liveUpstreams;
    return {
      marketplace: 'rapidapi',
      label: 'RapidAPI',
      available: true,
      availabilityNote: live
        ? 'Live calls enabled. Requests use your own RapidAPI key and existing subscriptions.'
        : 'Live calls are disabled in this environment (ARK3_LIVE_UPSTREAMS=false). Endpoints can be imported but will not be called.',
      discovery: 'unknown',
      discoveryNote:
        'No verified API lists a key’s subscriptions, and subscriptions may be account-wide. Import the endpoints you already subscribe to manually.',
      liveDispatch: live,
    };
  }
  validateCredential() {
    // A RapidAPI key can only be proven by calling an API it is subscribed
    // to, which may cost money. It stays "unverified" until the first valid
    // response; a 401/403 then marks it invalid.
    return Promise.resolve('unverified' as const);
  }
  buildAuthHeaders(secret: string, _auth: Record<string, string>, req: UpstreamRequest) {
    // X-RapidAPI-Host comes from the endpoint's static headers; it must be
    // verified per listing by the customer at import.
    return { 'x-rapidapi-key': secret, 'x-rapidapi-host': req.headers['x-rapidapi-host'] ?? new URL(req.url).hostname };
  }
  canDispatch() {
    return loadConfig().liveUpstreams;
  }
}

/**
 * Zyla API Hub: one account key for every API the customer subscribes to. Calls go to
 * https://zylalabs.com/api/{apiId}/{name}/{endpointId}/{endpoint} with "Authorization: Bearer <key>".
 * Its API pages are read through ScraperAPI (they sit behind a bot check); see zyla-listing.ts.
 */
class ZylaConnector implements Connector {
  info(): ConnectorInfo {
    const live = loadConfig().liveUpstreams;
    return {
      marketplace: 'zyla',
      label: 'Zyla API Hub',
      available: true,
      availabilityNote: live
        ? 'Live calls enabled. Requests use your own Zyla API key and existing subscriptions.'
        : 'Live calls are disabled in this environment (ARK3_LIVE_UPSTREAMS=false). APIs can be imported but will not be called.',
      discovery: 'unknown',
      discoveryNote: 'Zyla doesn’t list a key’s subscriptions; add the APIs you subscribe to by their Zyla page links.',
      liveDispatch: live,
    };
  }
  validateCredential() {
    // Like RapidAPI, a key can only be proven by calling an API it's subscribed to.
    return Promise.resolve('unverified' as const);
  }
  buildAuthHeaders(secret: string) {
    return { authorization: `Bearer ${secret}` };
  }
  canDispatch() {
    return loadConfig().liveUpstreams;
  }
}

/**
 * API.market: one account key for every product the customer subscribes to. Calls go to
 * https://prod.api.market/api/v1/{provider}/{product}{path} with "x-api-market-key: <key>".
 * Product pages are public and not behind a bot check; see apimarket-listing.ts.
 */
class ApiMarketConnector implements Connector {
  info(): ConnectorInfo {
    const live = loadConfig().liveUpstreams;
    return {
      marketplace: 'apimarket',
      label: 'API.market',
      available: true,
      availabilityNote: live
        ? 'Live calls enabled. Requests use your own API.market key and existing subscriptions.'
        : 'Live calls are disabled in this environment (ARK3_LIVE_UPSTREAMS=false). APIs can be imported but will not be called.',
      discovery: 'unknown',
      discoveryNote: 'API.market doesn’t list a key’s subscriptions; add the APIs you subscribe to by their product page links.',
      liveDispatch: live,
    };
  }
  validateCredential() {
    return Promise.resolve('unverified' as const);
  }
  buildAuthHeaders(secret: string) {
    return { 'x-api-market-key': secret };
  }
  canDispatch() {
    return loadConfig().liveUpstreams;
  }
}

// Direct connections to individual HTTPS APIs are deliberately not offered
// (product decision, 2026-11-27): upstream access comes only through
// supported marketplaces. There is no 'direct' connector, so the API refuses
// to create one and nothing can dispatch through one.

const CONNECTORS: Record<Marketplace, Connector> = {
  mock: new MockConnector(),
  rapidapi: new RapidApiConnector(),
  zyla: new ZylaConnector(),
  apimarket: new ApiMarketConnector(),
};

export const MARKETPLACES = Object.keys(CONNECTORS) as Marketplace[];
export const connectorFor = (m: string): Connector | undefined => CONNECTORS[m as Marketplace];
