// Connectors handle authentication and (where genuinely supported)
// discovery of the customer's existing subscriptions. Endpoint semantics
// live in adapters, not here. Credentials are only ever added here, after
// the adapter has built the request.

import { UpstreamRequest } from '../adapters/mapping';
import { loadConfig } from '../config';
import { sendHttp } from '../net/http';

export type Marketplace = 'mock' | 'rapidapi' | 'direct' | 'zyla' | 'datalayer';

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

class DirectHttpConnector implements Connector {
  info(): ConnectorInfo {
    const live = loadConfig().liveUpstreams;
    return {
      marketplace: 'direct',
      label: 'Direct HTTP provider',
      available: true,
      availabilityNote: live ? 'Live calls enabled.' : 'Live calls are disabled in this environment (ARK3_LIVE_UPSTREAMS=false).',
      discovery: 'unsupported',
      discoveryNote: 'Direct providers have no subscription discovery. Import endpoints manually.',
      liveDispatch: live,
    };
  }
  validateCredential() {
    return Promise.resolve('unverified' as const);
  }
  buildAuthHeaders(secret: string, auth: Record<string, string>) {
    const header = (auth.header || 'authorization').toLowerCase();
    return { [header]: auth.scheme ? `${auth.scheme} ${secret}` : secret };
  }
  canDispatch() {
    return loadConfig().liveUpstreams;
  }
}

class UnverifiedConnector implements Connector {
  constructor(
    private readonly marketplace: Marketplace,
    private readonly label: string,
    private readonly note: string,
  ) {}
  info(): ConnectorInfo {
    return {
      marketplace: this.marketplace,
      label: this.label,
      available: false,
      availabilityNote: this.note,
      discovery: 'unknown',
      discoveryNote: 'Discovery capability has not been verified.',
      liveDispatch: false,
    };
  }
  validateCredential(): Promise<'unverified'> {
    return Promise.reject(new Error(`${this.label} is not available yet`));
  }
  buildAuthHeaders(): Record<string, string> {
    throw new Error(`${this.label} is not available yet`);
  }
  canDispatch() {
    return false;
  }
}

const CONNECTORS: Record<Marketplace, Connector> = {
  mock: new MockConnector(),
  rapidapi: new RapidApiConnector(),
  direct: new DirectHttpConnector(),
  zyla: new UnverifiedConnector(
    'zyla',
    'Zyla API Hub',
    'Not available yet: access, terms for gateway use and the auth pattern are still being verified.',
  ),
  datalayer: new UnverifiedConnector(
    'datalayer',
    'Datalayer',
    'Not available yet: the exact platform behind this name and its integration contract have not been verified.',
  ),
};

export const MARKETPLACES = Object.keys(CONNECTORS) as Marketplace[];
export const connectorFor = (m: string): Connector | undefined => CONNECTORS[m as Marketplace];
