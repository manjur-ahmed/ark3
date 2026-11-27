// Bounded outbound HTTP: hard timeout, no redirects, capped body size and
// JSON depth. Raw response headers never leave this module except the few
// the router needs (Retry-After and rate-limit headers).

import { UpstreamRequest } from '../adapters/mapping';

export const MAX_RESPONSE_BYTES = 1_000_000;
export const MAX_JSON_DEPTH = 32;

export type TransportFailure = 'timeout' | 'network' | 'redirect' | 'too_large' | 'not_json';

export interface HttpResult {
  status: number;
  json?: unknown;
  failure?: TransportFailure;
  retryAfterMs?: number;
  quotaHeaders: Record<string, string>;
  durationMs: number;
}

function depthOk(value: unknown, depth = 0): boolean {
  if (depth > MAX_JSON_DEPTH) return false;
  if (value && typeof value === 'object') {
    for (const v of Object.values(value)) if (!depthOk(v, depth + 1)) return false;
  }
  return true;
}

export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return Math.min(Number(value) * 1000, 3_600_000);
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, Math.min(at - now, 3_600_000));
}

export async function sendHttp(req: UpstreamRequest, timeoutMs: number): Promise<HttpResult> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));
  const done = (r: Omit<HttpResult, 'durationMs'>): HttpResult => ({ ...r, durationMs: Date.now() - started });
  try {
    const res = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body,
      redirect: 'manual',
      signal: controller.signal,
    });
    const quotaHeaders: Record<string, string> = {};
    for (const [k, v] of res.headers) if (/^x-rate?limit-|^x-ratelimit/i.test(k)) quotaHeaders[k.toLowerCase()] = v;
    const retryAfterMs = parseRetryAfter(res.headers.get('retry-after'));
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel();
      return done({ status: res.status, failure: 'redirect', quotaHeaders });
    }
    const declared = Number(res.headers.get('content-length') ?? 0);
    if (declared > MAX_RESPONSE_BYTES) {
      await res.body?.cancel();
      return done({ status: res.status, failure: 'too_large', quotaHeaders, retryAfterMs });
    }
    // Read with a running cap; content-length can lie or be absent.
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader) {
      for (;;) {
        const { done: finished, value } = await reader.read();
        if (finished) break;
        size += value.byteLength;
        if (size > MAX_RESPONSE_BYTES) {
          await reader.cancel();
          return done({ status: res.status, failure: 'too_large', quotaHeaders, retryAfterMs });
        }
        chunks.push(value);
      }
    }
    const text = Buffer.concat(chunks).toString('utf8');
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      return done({ status: res.status, failure: res.ok ? 'not_json' : undefined, quotaHeaders, retryAfterMs });
    }
    if (!depthOk(json)) return done({ status: res.status, failure: 'not_json', quotaHeaders, retryAfterMs });
    return done({ status: res.status, json, quotaHeaders, retryAfterMs });
  } catch {
    return done({ status: 0, failure: controller.signal.aborted ? 'timeout' : 'network', quotaHeaders: {} });
  } finally {
    clearTimeout(timer);
  }
}
