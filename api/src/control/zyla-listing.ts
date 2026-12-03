// Zyla API Hub: read an API's public page to learn its endpoints, inputs and example responses.
// Accepts either the API's page (zylalabs.com/api-marketplace/{category}/{name}/{apiId}) or one of its
// call URLs (zylalabs.com/api/{apiId}/{name}/{endpointId}/{endpoint}); the page loads by API ID alone.
// Zyla's pages sit behind a bot check, so fetchPublicPage reads them through ScraperAPI when needed.
// Calls go to https://zylalabs.com/api/... with "Authorization: Bearer <the customer's Zyla key>".

import { fetchPublicPage, PageFetchError } from '../net/page-fetch';
import { Listing, ListingEndpoint, ListingError, ListingParam } from './rapidapi-listing';

const LISTING = /^https?:\/\/(?:www\.)?zylalabs\.com\/api-marketplace\/[^/?#]+\/[^/?#]+\/(\d{1,9})\/?(?:[?#].*)?$/i;
const CALL = /^https?:\/\/(?:www\.)?zylalabs\.com\/api\/(\d{1,9})(?:\/[^?#]*)?(?:[?#].*)?$/i;

export interface ZylaLink {
  kind: 'zyla';
  apiId: string;
  /** The API's page, loaded by its ID (the category and name parts of the path don't matter). */
  url: string;
}

/** A Zyla API page or call URL, or null if the link isn't Zyla's. */
export function parseZylaLink(raw: string): ZylaLink | null {
  const s = raw.trim();
  const m = LISTING.exec(s) ?? CALL.exec(s);
  if (!m) return null;
  return { kind: 'zyla', apiId: m[1], url: `https://zylalabs.com/api-marketplace/api/api/${m[1]}` };
}

const decode = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&#x27;/gi, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&');

const text = (html: string) =>
  decode(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

function json(s: string): unknown {
  try {
    return JSON.parse(decode(s));
  } catch {
    return undefined;
  }
}

/** One endpoint's block of the page. */
function parseEndpoint(id: string, block: string): ListingEndpoint | null {
  const method = /endpoint-method-pill--(get|post)\b/i.exec(block)?.[1]?.toUpperCase() as 'GET' | 'POST' | undefined;
  const url = /class="codebox--dark__url">\s*(https:\/\/zylalabs\.com\/api\/[^<\s]+)\s*</i.exec(block)?.[1];
  if (!method || !url) return null;
  const name = text(/class="endpoint-name-text">([\s\S]*?)<\/span>/i.exec(block)?.[1] ?? `Endpoint ${id}`);
  const description = text(/class="marketplace-endpoint-description[^"]*">([\s\S]*?)<\/div>/i.exec(block)?.[1] ?? '');

  const params: ListingParam[] = [];
  let bodyExample: Record<string, unknown> | undefined;
  const table = /<table class="spec-table"[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/i.exec(block)?.[1] ?? '';
  for (const row of table.match(/<tr>[\s\S]*?<\/tr>/gi) ?? []) {
    const pname = text(/spec-code--name">([\s\S]*?)<\/code>/i.exec(row)?.[1] ?? '');
    // Some providers list the key header as an input; ark3 sends the customer's key itself.
    if (!pname || /^authorization$/i.test(pname)) continue;
    const required = /spec-badge--required/i.test(row);
    const pdesc = clip(text(/class="spec-desc">([\s\S]*?)<\/span>/i.exec(row)?.[1] ?? ''), 300);
    if (/^request body$/i.test(pname)) {
      // A JSON body: its example is the test form's textarea; each top-level key becomes a body input.
      const ex = json(/<textarea[^>]*id="request_body"[^>]*>([\s\S]*?)<\/textarea>/i.exec(block)?.[1] ?? '');
      if (ex && typeof ex === 'object' && !Array.isArray(ex)) {
        bodyExample = ex as Record<string, unknown>;
        for (const [k, v] of Object.entries(bodyExample)) {
          params.push({
            name: k,
            in: 'body',
            required,
            description: '',
            // Only plain values make a usable example; objects and lists stay in the body example.
            ...(typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? { example: String(v) } : {}),
          });
        }
      }
      continue;
    }
    // The example value is the test form's prefilled input for this parameter.
    const input = new RegExp(`<input[^>]*name="${pname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`, 'i').exec(block)?.[0] ?? '';
    const example = /\svalue="([^"]*)"/i.exec(input)?.[1];
    params.push({ name: pname, in: 'query', required, description: pdesc, ...(example ? { example: decode(example) } : {}) });
  }

  const raw = /data-raw-source="([^"]*)"/i.exec(block)?.[1];
  const responseExample = raw === undefined ? undefined : json(raw);
  return {
    method,
    route: new URL(url).pathname,
    name: clip(name, 120),
    description: clip(description, 1000),
    params,
    ...(bodyExample ? { bodyExample } : {}),
    ...(responseExample !== undefined ? { responseExample } : {}),
  };
}

/** Parse a Zyla API page's HTML. */
export function parseZylaHtml(html: string, link: ZylaLink): Listing {
  const title = text(/<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s*\|\s*Zyla API Hub\s*$/i, '');
  const canonical = /<link rel="canonical" href="(https:\/\/zylalabs\.com\/api-marketplace\/[^"]+)"/i.exec(html)?.[1];
  const marks = [...html.matchAll(/data-cy="Endpoint-(\d+)"/g)];
  const seen = new Set<string>();
  const endpoints: ListingEndpoint[] = [];
  marks.forEach((m, i) => {
    if (seen.has(m[1])) return;
    const block = html.slice(m.index, marks[i + 1]?.index ?? m.index + 200_000);
    const e = parseEndpoint(m[1], block);
    if (e) {
      seen.add(m[1]);
      endpoints.push(e);
    }
  });
  if (!title || !endpoints.length) throw new ListingError('No endpoints found on this Zyla page');
  return {
    url: canonical ? decode(canonical) : link.url,
    // Zyla doesn't name an API's provider, so each API counts as its own provider, named by its title.
    owner: clip(title, 80),
    slug: link.apiId,
    title: clip(title, 120),
    host: 'zylalabs.com',
    endpoints,
  };
}

export async function fetchZylaListing(link: ZylaLink, fetchImpl: typeof fetch = fetch): Promise<Listing> {
  let html: string;
  try {
    html = await fetchPublicPage(link.url, fetchImpl);
  } catch (error) {
    if (error instanceof PageFetchError) throw new ListingError(error.message, error.transient);
    throw error;
  }
  return parseZylaHtml(html, link);
}
