// Reading a public API docs page (a marketplace listing the customer pasted). A normal fetch first;
// if the site answers with a bot check (e.g. Cloudflare's "Just a moment..." on Zyla), the page is
// fetched through ScraperAPI instead, when SCRAPERAPI_KEY is set. Used by the importers only, for
// public, logged-out pages: never with a customer's marketplace credentials.

export class PageFetchError extends Error {
  /** True when trying again might work (timeouts, network errors, 429, 5xx). */
  constructor(
    message: string,
    readonly transient = false,
  ) {
    super(message);
  }
}

const MAX_PAGE_BYTES = 6_000_000;
const DIRECT_TIMEOUT_MS = 30_000;
/** ScraperAPI recommends allowing up to about a minute for a page. */
const SCRAPER_TIMEOUT_MS = 70_000;

/** A bot-check page rather than the real one. */
export function isBotCheck(status: number, html: string): boolean {
  if (status !== 403 && status !== 503 && status !== 200) return false;
  return /<title>\s*(Just a moment|Attention Required)/i.test(html) || (status !== 200 && /cloudflare/i.test(html) && /challenge/i.test(html));
}

async function get(url: string, timeoutMs: number, fetchImpl: typeof fetch): Promise<{ status: number; html: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: controller.signal, headers: { accept: 'text/html', 'user-agent': 'ark3-importer/1.0' } });
    const html = await res.text();
    if (html.length > MAX_PAGE_BYTES) throw new PageFetchError('This page is unexpectedly large');
    return { status: res.status, html };
  } catch (error) {
    if (error instanceof PageFetchError) throw error;
    throw new PageFetchError(controller.signal.aborted ? 'Timed out reading this page' : 'Couldn’t reach this page', true);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchPublicPage(url: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const direct = await get(url, DIRECT_TIMEOUT_MS, fetchImpl).catch((e: unknown) => e as PageFetchError);
  if (!(direct instanceof PageFetchError) && direct.status === 200 && !isBotCheck(direct.status, direct.html)) return direct.html;

  const key = process.env.SCRAPERAPI_KEY;
  const blocked = !(direct instanceof PageFetchError) && isBotCheck(direct.status, direct.html);
  if (!key || !blocked) {
    if (direct instanceof PageFetchError) throw direct;
    throw new PageFetchError(`The page returned HTTP ${direct.status}`, direct.status === 429 || direct.status >= 500);
  }
  const via = await get(
    `https://api.scraperapi.com/?api_key=${encodeURIComponent(key)}&url=${encodeURIComponent(url)}`,
    SCRAPER_TIMEOUT_MS,
    fetchImpl,
  );
  if (via.status !== 200 || isBotCheck(via.status, via.html)) {
    throw new PageFetchError(
      `Couldn’t read this page (HTTP ${via.status} through the page fetcher)`,
      via.status === 429 || via.status >= 500 || via.status === 200,
    );
  }
  return via.html;
}
