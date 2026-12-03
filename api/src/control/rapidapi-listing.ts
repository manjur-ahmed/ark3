// Reads an API's public RapidAPI listing page (the same docs a developer sees
// in the browser) to learn its host, endpoints, parameters and examples.
// Only https://rapidapi.com/<owner>/api/<slug> is accepted; one bounded fetch
// per link the customer pastes, plus two more (CSRF token + GraphQL query) when
// the page leaves out the API's OpenAPI document. Nothing here uses the customer's key.
// Whether automated reads of listing pages are permitted is an open terms
// question (TODO.md); keep usage to explicit, customer-initiated imports.

// rapidapi.com/<owner>/api/<slug or display name>[/anything][?…]
const LISTING = /^https?:\/\/(?:www\.)?rapidapi\.com\/([A-Za-z0-9_.-]{1,80})\/api\/([^/?#]{1,200})(?:[/?#].*)?$/;
// <host>.p.rapidapi.com/<path>?<query>: a request URL for an API's gateway host
const HOST_URL = /^https:\/\/([a-z0-9-]{1,100})\.p\.rapidapi\.com(\/[^?#]*)?(?:\?([^#]*))?(?:#.*)?$/i;
const MAX_PAGE_BYTES = 6_000_000;

export interface ListingParam {
  name: string;
  in: 'query' | 'path' | 'header' | 'body';
  required: boolean;
  description: string;
  example?: string;
}

export interface ListingEndpoint {
  method: 'GET' | 'POST';
  route: string;
  name: string;
  description: string;
  params: ListingParam[];
  bodyExample?: Record<string, unknown>;
  responseExample?: unknown;
}

export interface Listing {
  url: string;
  owner: string;
  slug: string;
  title: string;
  host: string;
  endpoints: ListingEndpoint[];
}

export class ListingError extends Error {
  /** True when trying again might work (timeouts, network errors, 429, 5xx). */
  constructor(
    message: string,
    readonly transient = false,
  ) {
    super(message);
  }
}

export function parseListingUrl(raw: string): { owner: string; slug: string; url: string } {
  const m = LISTING.exec(raw.trim());
  if (!m)
    throw new ListingError(
      `"${raw}" isn't a RapidAPI link (expected https://rapidapi.com/<provider>/api/<name> or https://<api>.p.rapidapi.com/...)`,
    );
  let name: string;
  try {
    name = decodeURIComponent(m[2].replace(/\+/g, ' ')).trim();
  } catch {
    throw new ListingError(`"${raw}" has an invalid API name`);
  }
  if (!name || name.length > 120 || name.split('').some((ch) => ch.charCodeAt(0) < 32)) throw new ListingError(`"${raw}" has an invalid API name`);
  return { owner: m[1], slug: name, url: `https://rapidapi.com/${m[1]}/api/${encodeURIComponent(name)}` };
}

export type ParsedLink =
  | { kind: 'listing'; owner: string; slug: string; url: string }
  | { kind: 'host'; host: string; path: string; query: Record<string, string>; url: string };

/** A listing link (slug or display-name form) or a *.p.rapidapi.com request URL. */
export function parseLink(raw: string): ParsedLink {
  const text = raw.trim();
  const h = HOST_URL.exec(text);
  if (h) {
    const host = `${h[1].toLowerCase()}.p.rapidapi.com`;
    let path: string;
    try {
      path = decodeURIComponent(h[2] || '/');
    } catch {
      throw new ListingError(`"${raw}" has an invalid path`);
    }
    if (!/^\/[A-Za-z0-9._~\-/%]{0,300}$/.test(path)) throw new ListingError(`"${raw}" has an unsupported path`);
    const query = Object.fromEntries(
      [...new URLSearchParams(h[3] ?? '')]
        .filter(([k]) => /^[A-Za-z0-9_.-]{1,64}$/.test(k))
        .slice(0, 20)
        .map(([k, v]) => [k, v.slice(0, 300)]),
    );
    return { kind: 'host', host, path, query, url: `https://${host}` };
  }
  return { kind: 'listing', ...parseListingUrl(text) };
}

/** The API's real slug, when the page was reached by its display name. */
function canonicalSlug(flight: string, owner: string): string | null {
  const marker = `"getApiBySlug","${owner}","`;
  const i = flight.indexOf(marker);
  if (i < 0) return null;
  const m = /^([A-Za-z0-9_.-]{1,120})"/.exec(flight.slice(i + marker.length, i + marker.length + 130));
  return m ? m[1] : null;
}

/** Concatenate the Next.js flight payload chunks embedded in the page. */
export function decodeFlight(html: string): string {
  const re = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
  let m: RegExpExecArray | null;
  let txt = '';
  while ((m = re.exec(html))) txt += JSON.parse(m[1]) as string;
  return txt;
}

/** Parse the JSON value starting at `start` (object or array) by bracket matching. */
function parseJsonAt(txt: string, start: number): unknown {
  const open = txt[start];
  const close = open === '[' ? ']' : '}';
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < txt.length; i++) {
    const c = txt[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(txt.slice(start, i + 1));
  }
  throw new ListingError('Listing data was truncated');
}

const trim = (s: unknown, n: number) => (typeof s === 'string' ? (s.length > n ? `${s.slice(0, n)}…` : s) : '');

function example(p: any): string | undefined {
  const v = p?.example ?? p?.schema?.example ?? p?.schema?.default;
  return v === undefined || v === null || v === '' ? undefined : String(v).slice(0, 300);
}

function responseExampleOf(op: any): unknown {
  const content = op?.responses?.['200']?.content ?? op?.responses?.['201']?.content ?? {};
  const json = content['application/json'] ?? Object.values(content)[0];
  if (!json) return undefined;
  if (json.example !== undefined) return json.example;
  const first = json.examples && Object.values(json.examples)[0];
  if (first && typeof first === 'object' && 'value' in first) return first.value;
  return json.schema?.example;
}

/** Resolve a local "#/components/..." reference, one level deep. */
function deref(spec: any, node: any): any {
  if (node && typeof node.$ref === 'string' && node.$ref.startsWith('#/')) {
    return node.$ref
      .slice(2)
      .split('/')
      .reduce((n: any, k: string) => (n && typeof n === 'object' ? n[k] : undefined), spec);
  }
  return node;
}

/** JSON request body: documented params (from the schema) and an example body. */
function requestBodyOf(spec: any, op: any): { params: ListingParam[]; example?: Record<string, unknown> } {
  const content = deref(spec, op?.requestBody)?.content?.['application/json'];
  if (!content) return { params: [] };
  const schema = deref(spec, content.schema) ?? {};
  const props: Record<string, any> = schema.properties ?? {};
  const required = new Set<string>(Array.isArray(schema.required) ? schema.required : []);
  const params: ListingParam[] = Object.entries(props)
    .slice(0, 40)
    .map(([name, raw]) => {
      const p = deref(spec, raw) ?? {};
      return {
        name,
        in: 'body' as const,
        required: required.has(name),
        description: trim(p.description, 300),
        example: example({ example: p.example, schema: p }),
      };
    });
  let ex: unknown = content.example ?? schema.example;
  if (ex === undefined && content.examples) {
    const first = Object.values(content.examples)[0] as any;
    ex = first?.value;
  }
  if (ex === undefined) {
    const built = Object.fromEntries(params.filter((p) => p.example !== undefined && p.required).map((p) => [p.name, p.example]));
    if (Object.keys(built).length) ex = built;
  }
  return { params, example: ex && typeof ex === 'object' && !Array.isArray(ex) ? (ex as Record<string, unknown>) : undefined };
}

/** The API's current public host from the listing data ("publicdns": [{ "address": ..., "current": true }]). */
export function currentPublicHost(flight: string): string | undefined {
  for (const m of flight.matchAll(/"publicdns":(\[[^\]]*\])/g)) {
    try {
      const entries = JSON.parse(m[1]) as Array<{ address?: string; current?: boolean }>;
      const current = entries.find((e) => e.current && /^[a-z0-9-]+\.p\.rapidapi\.com$/.test(e.address ?? ''));
      if (current?.address) return current.address;
    } catch {
      // Not plain JSON here; keep looking.
    }
  }
  return undefined;
}

/** Extract host, endpoints and (when published) the OpenAPI details from page HTML. */
export function parseListingHtml(html: string, ref: { owner: string; slug: string; url: string }, fallbackSpec?: unknown): Listing {
  return readListing(html, ref, fallbackSpec).listing;
}

/**
 * Like parseListingHtml, and also says whether the page lacked its OpenAPI document. Some listings
 * (e.g. irrors-apis/instagram-looter2) leave it out of the page; RapidAPI's own page then loads it
 * in the browser, and fetchListing does the same (see fetchListingSpec).
 */
function readListing(
  html: string,
  ref: { owner: string; slug: string; url: string },
  fallbackSpec?: unknown,
): { listing: Listing; specMissing: boolean; versionId?: string } {
  const flight = decodeFlight(html);
  if (!flight) throw new ListingError('Couldn’t read this listing page');

  // The API version object carries the endpoint list and a pointer to the spec chunk.
  const at = flight.indexOf('"apiVersionType"');
  const versionStart = at < 0 ? -1 : flight.lastIndexOf('{"id":"apiversion_', at);
  if (versionStart < 0) throw new ListingError('No endpoints found on this listing');
  const version = parseJsonAt(flight, versionStart) as { id?: string; endpoints?: any[]; spec?: string | null };

  // Host: RapidAPI's own record of the API's current public host. Only if the page has none, the most
  // frequent *.p.rapidapi.com on it (that guess can be wrong: a provider's written docs may quote
  // another, stale host many times, e.g. ReefAPI's docs use vinted.p.rapidapi.com).
  const counts = new Map<string, number>();
  for (const h of html.match(/[a-z0-9-]+\.p\.rapidapi\.com/g) ?? []) counts.set(h, (counts.get(h) ?? 0) + 1);
  const host = currentPublicHost(flight) ?? [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!host) throw new ListingError('Couldn’t find this API’s host');

  let spec: any = null;
  if (typeof version.spec === 'string' && version.spec.startsWith('$')) {
    const id = version.spec.slice(1);
    const m = new RegExp(`(?:^|[^0-9a-f])${id}:T[0-9a-f]+,`).exec(flight);
    if (m) {
      const start = flight.indexOf('{', m.index + m[0].length - 1);
      try {
        spec = parseJsonAt(flight, start);
      } catch {
        spec = null;
      }
    }
  }
  const specMissing = !spec?.paths;
  if (specMissing && isSpec(fallbackSpec)) spec = fallbackSpec;

  const endpoints: ListingEndpoint[] = [];
  for (const e of version.endpoints ?? []) {
    const method = String(e.method).toUpperCase();
    if (e.isGraphQL || (method !== 'GET' && method !== 'POST') || typeof e.route !== 'string') continue;
    const op = spec?.paths?.[e.route]?.[method.toLowerCase()];
    const params: ListingParam[] = (op?.parameters ?? [])
      .filter((p: any) => ['query', 'path', 'header'].includes(p?.in) && typeof p?.name === 'string')
      .filter((p: any) => !/^x-rapidapi-/i.test(p.name))
      .slice(0, 40)
      .map((p: any) => ({
        name: p.name,
        in: p.in,
        required: Boolean(p.required) || p.in === 'path',
        description: trim(p.description, 300),
        example: example(p),
      }));
    const body = requestBodyOf(spec, op);
    params.push(...body.params);
    endpoints.push({
      method: method,
      route: e.route,
      name: trim(e.name || op?.summary || e.route, 120),
      description: trim(e.description || op?.description, 1500),
      params,
      bodyExample: body.example,
      responseExample: responseExampleOf(op),
    });
  }
  if (!endpoints.length) throw new ListingError('No REST endpoints found on this listing');
  // Display-name links resolve to the same page; keep the canonical slug link so an API is never imported twice.
  const slug = canonicalSlug(flight, ref.owner) ?? (/^[A-Za-z0-9_.-]+$/.test(ref.slug) ? ref.slug : null);
  const url = slug ? `https://rapidapi.com/${ref.owner}/api/${slug}` : ref.url;
  return {
    listing: { url, owner: ref.owner, slug: slug ?? ref.slug, title: trim(spec?.info?.title || slug || ref.slug, 120), host, endpoints },
    specMissing,
    versionId: typeof version.id === 'string' ? version.id : undefined,
  };
}

const isSpec = (v: unknown): v is { paths: Record<string, unknown> } =>
  Boolean(v && typeof v === 'object' && (v as any).paths && typeof (v as any).paths === 'object');

const SPEC_QUERY = `query getApiOas($apiVersionId: ID, $apiSlug: String, $apiOwnerSlug: String) {
  exportOpenApiDocument(apiVersionId: $apiVersionId, apiSlug: $apiSlug, ownerSlug: $apiOwnerSlug, includeExtensions: false) {
    openapi info { title version description } servers { url } paths components
  }
}`;

/**
 * The API's OpenAPI document, read the way RapidAPI's own listing page loads it in the browser:
 * a CSRF token from rapidapi.com/gateway/csrf, then one GraphQL query (getApiOas). This is an
 * internal, undocumented RapidAPI interface (product decision 2026-12-02, see TODO.md); it uses
 * no customer key and returns only what the public page shows. Returns null if anything about
 * it fails or changes, so the import falls back to what the page itself had.
 */
export async function fetchListingSpec(
  ref: { owner: string; slug: string },
  versionId: string | undefined,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<{ paths: Record<string, unknown> } | null> {
  try {
    const headers: Record<string, string> = { accept: 'application/json', 'user-agent': 'ark3-importer/1.0' };
    const csrfRes = await fetchImpl('https://rapidapi.com/gateway/csrf', { signal, redirect: 'manual', headers });
    if (csrfRes.status !== 200) return null;
    const token = ((await csrfRes.json()) as { csrfToken?: unknown })?.csrfToken;
    if (typeof token !== 'string' || !token) return null;
    const cookies = (csrfRes.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
    const res = await fetchImpl('https://rapidapi.com/gateway/graphql', {
      method: 'POST',
      signal,
      redirect: 'manual',
      headers: { ...headers, 'content-type': 'application/json', 'csrf-token': token, ...(cookies ? { cookie: cookies } : {}) },
      body: JSON.stringify({
        operationName: 'getApiOas',
        query: SPEC_QUERY,
        variables: { apiOwnerSlug: ref.owner, apiSlug: ref.slug, ...(versionId ? { apiVersionId: versionId } : {}) },
      }),
    });
    if (res.status !== 200) return null;
    const text = await res.text();
    if (text.length > MAX_PAGE_BYTES) return null;
    const doc = (JSON.parse(text) as { data?: { exportOpenApiDocument?: unknown } })?.data?.exportOpenApiDocument;
    return isSpec(doc) ? doc : null;
  } catch {
    return null;
  }
}

/** Reads a listing, retrying once after a short pause if RapidAPI was slow, unreachable or briefly refused (429/5xx). */
export async function fetchListing(rawUrl: string, fetchImpl: typeof fetch = fetch): Promise<Listing> {
  try {
    return await fetchListingOnce(rawUrl, fetchImpl);
  } catch (error) {
    if (!(error instanceof ListingError) || !error.transient) throw error;
    await new Promise((r) => setTimeout(r, 1_500));
    return fetchListingOnce(rawUrl, fetchImpl);
  }
}

async function fetchListingOnce(rawUrl: string, fetchImpl: typeof fetch): Promise<Listing> {
  const ref = parseListingUrl(rawUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const res = await fetchImpl(ref.url, {
      signal: controller.signal,
      redirect: 'manual',
      headers: { accept: 'text/html', 'user-agent': 'ark3-importer/1.0' },
    });
    if (res.status !== 200) throw new ListingError(`RapidAPI returned HTTP ${res.status} for this listing`, res.status === 429 || res.status >= 500);
    const html = await res.text();
    if (html.length > MAX_PAGE_BYTES) throw new ListingError('Listing page is unexpectedly large');
    const first = readListing(html, ref);
    if (!first.specMissing) return first.listing;
    const spec = await fetchListingSpec({ owner: ref.owner, slug: first.listing.slug }, first.versionId, fetchImpl, controller.signal);
    return spec ? readListing(html, ref, spec).listing : first.listing;
  } catch (error) {
    if (error instanceof ListingError) throw error;
    throw new ListingError(controller.signal.aborted ? 'Timed out reading the listing' : 'Couldn’t reach RapidAPI', true);
  } finally {
    clearTimeout(timer);
  }
}

/** Example request for an endpoint from its documented examples (required params only). */
export function sampleRequestFor(e: ListingEndpoint): {
  query: Record<string, string>;
  pathParams: Record<string, string>;
  body?: Record<string, unknown>;
} {
  const query: Record<string, string> = {};
  const pathParams: Record<string, string> = {};
  for (const p of e.params) {
    if (!p.required || p.example === undefined) continue;
    if (p.in === 'query') query[p.name] = p.example;
    else if (p.in === 'path') pathParams[p.name] = p.example;
  }
  // No required inputs but documented optional ones (e.g. "username or id"): an empty call would
  // usually just be refused, so use the first optional query input that has an example.
  if (!e.params.some((p) => p.required) && !e.bodyExample) {
    const first = e.params.find((p) => p.in === 'query' && p.example !== undefined);
    if (first) query[first.name] = first.example!;
  }
  return { query, pathParams, ...(e.bodyExample ? { body: e.bodyExample } : {}) };
}
