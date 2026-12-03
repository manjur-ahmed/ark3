// One real call to an endpoint, with the customer's key, to learn what it returns when its docs show no
// example response. Used by onboarding's consented "test request" and by builds (the customer agreed to
// one call per endpoint that has no documented example).

import type { SampleRequest } from '../control/ai-mapper';
import type { UpstreamRequest } from '../adapters/mapping';

export interface SampleableEndpoint {
  method: 'GET' | 'POST';
  base_url: string;
  path: string;
  static_headers: Record<string, string> | null;
  sample_request: SampleRequest | null;
}

/** The request for an endpoint's example inputs, or null if its path still has a placeholder with no example value. */
export function buildSampleRequest(ep: SampleableEndpoint): UpstreamRequest | null {
  const sample = ep.sample_request ?? {};
  let path = ep.path;
  for (const [k, v] of Object.entries(sample.pathParams ?? {})) path = path.split(`{${k}}`).join(encodeURIComponent(v));
  if (/\{[^}]*\}/.test(path)) return null;
  const url = new URL(ep.base_url);
  url.pathname = (url.pathname.replace(/\/$/, '') + path).replace(/\/{2,}/g, '/');
  url.search = new URLSearchParams(sample.query ?? {}).toString();
  const req: UpstreamRequest = { method: ep.method, url: url.toString(), headers: { accept: 'application/json', ...(ep.static_headers ?? {}) } };
  if (ep.method === 'POST') {
    req.headers['content-type'] = 'application/json';
    req.body = JSON.stringify(sample.body ?? {});
  }
  return req;
}

/**
 * A live response cut down to an example: the first few items of every list, long strings shortened. It keeps
 * the response's shape (which is all the mapping needs) without storing, or sending to the AI, a whole page of data.
 */
export function trimExample(value: unknown, depth = 0): unknown {
  if (depth > 12) return null;
  if (Array.isArray(value)) return value.slice(0, 3).map((v) => trimExample(v, depth + 1));
  if (typeof value === 'string') return value.length > 300 ? `${value.slice(0, 300)}…` : value;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, trimExample(v, depth + 1)]));
  }
  return value;
}

/** Whether a response is worth keeping as an example: some data, not an empty object or list. */
export function hasData(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value as object).length > 0;
  return true;
}
