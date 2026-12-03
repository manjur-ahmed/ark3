// API.market: read a product's public page (api.market/store/{provider}/{product}) to learn its endpoints.
// The page embeds its data as JSON (__NEXT_DATA__): the endpoint list (method + path) is structured, while
// inputs and examples are in the provider's Markdown description, which most providers write from
// API.market's template (Base URL, Authentication, then per endpoint: Method, Endpoint, a Parameters table,
// Example Request, Example Response). API.market deliberately leaves full OpenAPI specs out of public pages,
// so where a provider's description omits something, ark3 doesn't have it.
// Calls go to https://prod.api.market/api/v1/{provider}/{product}{path} with "x-api-market-key: <key>".

import { fetchPublicPage, PageFetchError } from '../net/page-fetch';
import { Listing, ListingEndpoint, ListingError, ListingParam } from './rapidapi-listing';

const PAGE = /^https?:\/\/(?:www\.)?api\.market\/(?:_classic\/)?store\/([a-z0-9][a-z0-9-]{0,79})\/([a-z0-9][a-z0-9-]{0,119})\/?(?:[?#].*)?$/i;
const CALL = /^https?:\/\/prod\.api\.market\/api\/v1\/([a-z0-9][a-z0-9-]{0,79})\/([a-z0-9][a-z0-9-]{0,119})(?:[/?#].*)?$/i;

export interface ApiMarketLink {
  kind: 'apimarket';
  provider: string;
  product: string;
  /** The product's public page. */
  url: string;
}

/** An API.market product page or call URL, or null if the link isn't API.market's. */
export function parseApiMarketLink(raw: string): ApiMarketLink | null {
  const m = PAGE.exec(raw.trim()) ?? CALL.exec(raw.trim());
  if (!m) return null;
  const [provider, product] = [m[1].toLowerCase(), m[2].toLowerCase()];
  return { kind: 'apimarket', provider, product, url: `https://api.market/store/${provider}/${product}` };
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const json = (s: string): unknown => {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
};
const unwrap = (cell: string) => cell.replace(/`/g, '').trim();
const AUTH_HEADERS = /^(x-api-market-key|x-magicapi-key|content-type|accept|authorization)$/i;

/** Where each endpoint's documentation starts in the description (by its exact path), or -1. */
function sectionStarts(md: string, endpoints: Array<{ path: string }>): number[] {
  const docs = Math.max(0, md.search(/^#+\s*API Documentation/im));
  return endpoints.map(({ path }) => {
    const esc = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // The exact path, not a longer one that starts with it (/predictions vs /predictions/{id}).
    const re = new RegExp(`${esc}(?![A-Za-z0-9_/{-])`, 'g');
    const hits = [...md.matchAll(re)].map((m) => m.index);
    // Prefer where the endpoint is defined (an "**Endpoint:**" line or a call URL), then a heading, over a
    // passing mention in prose ("send a POST to /predictions...").
    const line = (i: number) => md.slice(md.lastIndexOf('\n', i) + 1, md.indexOf('\n', i) < 0 ? md.length : md.indexOf('\n', i));
    const rank = (i: number) => (/\*\*Endpoint:?\*\*|prod\.api\.market/.test(line(i)) ? 0 : /^#/.test(line(i)) ? 1 : 2);
    const after = hits.filter((i) => i >= docs);
    const pool = after.length ? after : hits;
    const at = pool.sort((a, b) => rank(a) - rank(b) || a - b)[0];
    if (at === undefined) return -1;
    // The section begins at the heading above the first mention.
    const heading = md.lastIndexOf('\n#', at);
    return heading >= docs ? heading + 1 : at;
  });
}

/** The section's inputs table: the first table with a name column (not, say, a status-code table). */
function table(section: string): Array<Record<string, string>> {
  const cells = (l: string) =>
    l
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((c) => c.trim());
  // Contiguous runs of table lines.
  const tables: string[][] = [];
  let run: string[] = [];
  for (const l of [...section.split('\n'), '']) {
    if (l.trim().startsWith('|')) run.push(l);
    else if (run.length) {
      tables.push(run);
      run = [];
    }
  }
  for (const lines of tables) {
    if (lines.length < 3) continue;
    const head = cells(lines[0]).map((h) => h.toLowerCase());
    if (!head.some((h) => ['name', 'field', 'parameter', 'param'].includes(h))) continue;
    return lines
      .slice(2)
      .map(cells)
      .map((row) => Object.fromEntries(head.map((h, i) => [h, row[i] ?? ''])));
  }
  return [];
}

/** ```json blocks with the line or two of text just before each. */
function jsonBlocks(section: string): Array<{ before: string; value: unknown }> {
  return [...section.matchAll(/```json\s*\n([\s\S]*?)```/g)].map((m) => ({
    before: section.slice(Math.max(0, m.index - 160), m.index),
    value: json(m[1]),
  }));
}

function parseSection(path: string, method: 'GET' | 'POST', section: string): Omit<ListingEndpoint, 'route'> {
  const heading = /^#+\s*(?:\d+\.\s*)?(.+)$/m.exec(section)?.[1]?.trim() ?? path;
  const description =
    section
      .split('\n')
      .slice(1)
      .map((l) => l.trim())
      .find((l) => l && !/^(#|```|\||\*\*|!\[|curl|-|>)/.test(l)) ?? '';

  const curl = /curl[\s\S]*?(?=```)/.exec(section)?.[0] ?? '';
  const dataArg = /(?:-d|--data(?:-raw)?)\s+(['"])([\s\S]*?)\1/.exec(curl)?.[2];
  const curlUrl = /https:\/\/prod\.api\.market[^\s'"]+/.exec(curl)?.[0];
  const queryExamples = Object.fromEntries(curlUrl ? new URL(curlUrl.replace(/[{}]/g, '')).searchParams : []);

  const blocks = jsonBlocks(section);
  let bodyExample = dataArg ? json(dataArg) : undefined;
  if (bodyExample === undefined) bodyExample = blocks.find((b) => /request|input|body|payload/i.test(b.before) && !/respon/i.test(b.before))?.value;
  const okResponse = (b: { before: string }) => /respon|output|return/i.test(b.before) && !/\b[45]\d\d\b|error|fail/i.test(b.before);
  const responseExample = (
    blocks.find(okResponse) ?? blocks.find((b) => b.value !== undefined && b.value !== bodyExample && !/\b[45]\d\d\b|error/i.test(b.before))
  )?.value;

  const params: ListingParam[] = [];
  for (const row of table(section)) {
    const name = unwrap(row.name ?? row.field ?? row.parameter ?? row.param ?? '');
    if (!name || AUTH_HEADERS.test(name)) continue;
    const declared = (row.in ?? '').toLowerCase();
    const where: ListingParam['in'] = ['query', 'path', 'body', 'header'].includes(declared)
      ? (declared as ListingParam['in'])
      : path.includes(`{${name}}`)
        ? 'path'
        : method === 'GET'
          ? 'query'
          : 'body';
    if (where === 'header') continue;
    const fromBody = bodyExample && typeof bodyExample === 'object' ? (bodyExample as Record<string, unknown>)[name] : undefined;
    const example =
      queryExamples[name] ??
      (typeof fromBody === 'string' || typeof fromBody === 'number' || typeof fromBody === 'boolean' ? String(fromBody) : undefined);
    params.push({
      name,
      in: where,
      required: /^(yes|true|required)/i.test(row.required ?? ''),
      description: clip(unwrap(row.description ?? ''), 300),
      ...(example !== undefined ? { example } : {}),
    });
  }
  // No table: take inputs from the example body and the example URL.
  if (!params.length) {
    if (bodyExample && typeof bodyExample === 'object' && !Array.isArray(bodyExample)) {
      for (const [k, v] of Object.entries(bodyExample as Record<string, unknown>)) {
        params.push({
          name: k,
          in: 'body',
          required: true,
          description: '',
          ...(typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? { example: String(v) } : {}),
        });
      }
    }
    for (const [k, v] of Object.entries(queryExamples)) params.push({ name: k, in: 'query', required: true, description: '', example: v });
  }
  for (const name of path.match(/\{([^}]+)\}/g)?.map((p) => p.slice(1, -1)) ?? []) {
    if (!params.some((p) => p.name === name)) params.push({ name, in: 'path', required: true, description: '' });
  }
  return {
    method,
    name: clip(heading, 120),
    description: clip(description, 1000),
    params,
    ...(bodyExample && typeof bodyExample === 'object' && !Array.isArray(bodyExample) ? { bodyExample: bodyExample as Record<string, unknown> } : {}),
    ...(responseExample !== undefined ? { responseExample } : {}),
  };
}

/** Parse a product page's HTML. */
export function parseApiMarketHtml(html: string, link: ApiMarketLink): Listing {
  const raw = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html)?.[1];
  const product = (raw ? (json(raw) as any) : undefined)?.props?.pageProps?.publicProduct;
  if (!product) throw new ListingError('Couldn’t read this API.market page');
  const configs: any[] = (product.pricingPlans ?? []).map((p: any) => p.currentProductConfig).filter(Boolean);
  const prefix = String(configs.find((c) => c.apiPrefix)?.apiPrefix ?? product.slug ?? link.product);
  const provider = String(product.workspace?.slug ?? link.provider);
  const unique = new Map<string, { path: string; method: 'GET' | 'POST' }>();
  for (const e of configs.flatMap((c) => c.endpoints ?? [])) {
    const method = String(e.requestType ?? '').toUpperCase();
    if ((method === 'GET' || method === 'POST') && typeof e.path === 'string' && e.path.startsWith('/'))
      unique.set(`${method} ${e.path}`, { path: e.path, method });
  }
  const list = [...unique.values()];
  if (!list.length) throw new ListingError('No endpoints found on this API.market page');

  const md = String(product.description ?? '');
  const starts = sectionStarts(md, list);
  const sorted = [...new Set(starts.filter((s) => s >= 0))].sort((a, b) => a - b);
  const endpoints: ListingEndpoint[] = list.map((e, i) => {
    const start = starts[i];
    // A section runs to the next endpoint, or to the next heading at its own level or above
    // (e.g. "## Status Codes" after the last "#### endpoint").
    let end = start < 0 ? -1 : (sorted.find((s) => s > start) ?? md.length);
    const level = /^(#+)\s/.exec(md.slice(start))?.[1].length;
    if (start >= 0 && level) {
      const next = new RegExp(`\\n#{1,${level}}\\s`, 'g');
      next.lastIndex = start + 1;
      const m = next.exec(md);
      if (m && m.index < end) end = m.index;
    }
    const section = start < 0 ? '' : md.slice(start, end);
    return { route: `/api/v1/${provider}/${prefix}${e.path}`, ...parseSection(e.path, e.method, section || `# ${e.path}`) };
  });
  return {
    url: link.url,
    // API.market shows who provides each product, so that's the provider.
    owner: clip(String(product.workspace?.name ?? provider), 80),
    slug: String(product.slug ?? link.product),
    title: clip(String(product.title ?? link.product), 120),
    host: 'prod.api.market',
    endpoints,
  };
}

export async function fetchApiMarketListing(link: ApiMarketLink, fetchImpl: typeof fetch = fetch): Promise<Listing> {
  let html: string;
  try {
    html = await fetchPublicPage(link.url, fetchImpl);
  } catch (error) {
    if (error instanceof PageFetchError) throw new ListingError(error.message, error.transient);
    throw error;
  }
  return parseApiMarketHtml(html, link);
}
