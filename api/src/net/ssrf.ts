// SSRF guard for customer-imported endpoints. Rules:
//  - https only, default port, no userinfo, hostname not an IP literal
//  - hostname must not be localhost / *.local / *.internal / metadata names
//  - every DNS answer must be a public unicast address
// The one exception is the synthetic mock marketplace, whose single origin
// is configured by the operator (ARK3_MOCK_UPSTREAM_URL) and is refused in
// production by config.ts.

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export class UnsafeUrlError extends Error {}

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((n, part) => (n << 8) + Number(part), 0) >>> 0;
}

const V4_BLOCKS: Array<[string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) {
    const n = ipv4ToInt(ip);
    return !V4_BLOCKS.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === (ipv4ToInt(base) & mask);
    });
  }
  if (family === 6) {
    const lower = ip.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicAddress(mapped[1]);
    if (lower === '::' || lower === '::1') return false;
    const first = parseInt(lower.split(':')[0] || '0', 16);
    if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7 unique local
    if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10 link local
    if ((first & 0xff00) === 0xff00) return false; // multicast
    if (lower.startsWith('2001:db8') || lower.startsWith('64:ff9b') || lower.startsWith('100::')) return false;
    return true;
  }
  return false;
}

const BLOCKED_NAMES = [/^localhost$/i, /\.localhost$/i, /\.local$/i, /\.internal$/i, /^metadata(\.|$)/i, /\.home\.arpa$/i];

/** Structural check, no network. Returns the normalised origin. */
export function checkUrlShape(raw: string, opts: { mockOrigin?: string; allowMock: boolean }): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError('Not a valid URL');
  }
  if (opts.allowMock && opts.mockOrigin && url.origin === opts.mockOrigin) return url.origin;
  if (url.protocol !== 'https:') throw new UnsafeUrlError('Only https upstreams are allowed');
  if (url.username || url.password) throw new UnsafeUrlError('Credentials in URLs are not allowed');
  if (url.port && url.port !== '443') throw new UnsafeUrlError('Only the default https port is allowed');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) throw new UnsafeUrlError('IP address hosts are not allowed; use a DNS name');
  if (!host.includes('.') || BLOCKED_NAMES.some((r) => r.test(host))) throw new UnsafeUrlError('Host is not allowed');
  if (url.search || url.hash) throw new UnsafeUrlError('Base URL must not include a query or fragment');
  return url.origin;
}

const dnsCache = new Map<string, { ok: boolean; at: number }>();

/** Resolves the host and rejects private, loopback, link-local or reserved answers. */
export async function assertPublicHost(host: string, resolver = lookup): Promise<void> {
  const cached = dnsCache.get(host);
  if (cached && Date.now() - cached.at < 60_000) {
    if (!cached.ok) throw new UnsafeUrlError('Host resolves to a non-public address');
    return;
  }
  let answers: Array<{ address: string }>;
  try {
    answers = await resolver(host, { all: true, verbatim: true });
  } catch {
    throw new UnsafeUrlError('Host does not resolve');
  }
  const ok = answers.length > 0 && answers.every((a) => isPublicAddress(a.address));
  dnsCache.set(host, { ok, at: Date.now() });
  if (!ok) throw new UnsafeUrlError('Host resolves to a non-public address');
}
