import { Body, Controller, HttpCode, OnApplicationBootstrap, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { sealSecret, secretHint } from '../common/crypto';
import { ApiError } from '../common/http-error';
import { loadConfig } from '../config';
import { Db } from '../db/db';
import {
  getOperation,
  hydrateCustomOperation,
  latestOperation,
  loadCatalog,
  nestedUnderField,
  validateCustomOperation,
  validateInput,
} from '../operations/registry';
import type { CustomOperationRow, OperationDefinition } from '../operations/registry';
import { designContract, DESIGN_PROMPT_VERSION, planFunctions } from './ai-designer';
import type { Contract, DesignEndpoint, Plan, PlannedFunction } from './ai-designer';
import { MIN_CONFIDENCE, openAiConfig, PROMPT_VERSION, proposeWithOpenAi, sampleHash } from './ai-mapper';
import type { AiProposal, OpenAiConfig } from './ai-mapper';
import { DEFAULT_POLICY } from '../routing/policy';
import { FunctionsController } from './functions.controller';
import { slugify } from './groups.controller';
import { testMapping } from './proposer';
import { fetchListing, ListingError, parseLink, sampleRequestFor } from './rapidapi-listing';
import type { ParsedLink } from './rapidapi-listing';
import { fetchZylaListing, parseZylaLink } from './zyla-listing';
import { fetchApiMarketListing, parseApiMarketLink } from './apimarket-listing';
import type { Marketplace } from '../connectors/connectors';
import { audit, CurrentSession, parse, SessionGuard } from './session';
import { GatewayCore } from '../core/gateway-core';
import { buildSampleRequest, hasData, trimExample } from '../core/sample-call';
import { connectorFor } from '../connectors/connectors';
import type { Session } from './session';

const ImportBody = z.object({
  rapidApiKey: z.string().trim().min(8).max(200).optional(),
  zylaApiKey: z.string().trim().min(8).max(400).optional(),
  apiMarketKey: z.string().trim().min(8).max(400).optional(),
  /** Optional: a key can be saved on its own (Connect Platform step). */
  urls: z.array(z.string().trim().max(400)).max(50).default([]),
});

const DesignBody = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  /** Design into this existing group instead of creating one. */
  groupId: z.string().uuid().optional(),
  /** Defaults to every API imported from a listing link. */
  urls: z.array(z.string().trim().max(400)).min(1).max(50).optional(),
});

/**
 * "Paste your links" onboarding: import the customer's RapidAPI APIs from
 * their listing links, then let AI design one group of functions across them.
 */
const BuildBody = DesignBody.extend({
  groupId: z.string().uuid(),
  /** What the customer pasted on the links step: crawled (with retries) in the background before building. */
  links: z.array(z.string().trim().max(400)).min(1).max(50).optional(),
});

/** API.market's robots.txt asks for a second between requests; this keeps page reads at least that far apart. */
let lastApiMarketRead = 0;
async function politely<T>(read: () => Promise<T>): Promise<T> {
  const wait = lastApiMarketRead + 1_000 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastApiMarketRead = Date.now();
  return read();
}

/** Pauses before re-crawling API pages that failed for a passing reason (attempts 2 to 5). */
const CRAWL_BACKOFF_MS = [5_000, 15_000, 45_000, 120_000];

/** Tries per AI step: a function's contract, and each API's mapping for it. */
const MAX_ATTEMPTS = 5;
/** Functions built at once (each maps its endpoints 4 at a time). */
const FUNCTION_CONCURRENCY = 3;
/**
 * Build-time test calls for endpoints without a documented example: one at a time, about a second apart
 * (free plans often allow one request a second), each with a short timeout. They stop while the plan still
 * has SAMPLE_QUOTA_RESERVE requests left, so a build never uses up the customer's quota.
 */
const SAMPLE_GAP_MS = 1_100;
const SAMPLE_TIMEOUT_MS = 15_000;
const SAMPLE_QUOTA_RESERVE = 20;

/** Requests left on the plan, from the marketplace's rate-limit headers (the smallest if there are several). */
export function quotaRemaining(headers: Record<string, string>): number | null {
  const left = Object.entries(headers)
    .filter(([k]) => /requests-remaining$|hard-limit-remaining$/.test(k))
    .map(([, v]) => Number(v))
    .filter((n) => Number.isFinite(n));
  return left.length ? Math.min(...left) : null;
}

const MARKETPLACE_NAMES: Partial<Record<Marketplace, string>> = { rapidapi: 'RapidAPI', zyla: 'Zyla', apimarket: 'API.market' };

/** The marketplace a pasted link belongs to, or null if it isn't one ark3 recognises (import reports those). */
export function linkMarketplace(url: string): Marketplace | null {
  if (parseZylaLink(url)) return 'zyla';
  if (parseApiMarketLink(url)) return 'apimarket';
  try {
    return parseLink(url) ? 'rapidapi' : null;
  } catch {
    return null;
  }
}

/** Why a build's test call didn't give an example, in words for the customer. */
export function sampleProblem(status: number, failure: string | undefined, platform = 'the platform'): string {
  if (status === 401 || status === 403) return `${platform} refused the call (HTTP ${status}): check you’re subscribed to this API with the key you added`;
  if (status === 429) return `${platform} said the plan’s rate limit or quota was reached (HTTP 429)`;
  if (failure === 'timeout') return 'the API didn’t answer in time';
  if (status >= 200 && status < 300) return 'the API answered with no data for the example inputs';
  if (status >= 400 && status < 500) return `the API rejected the example inputs from its docs (HTTP ${status})`;
  if (status >= 500) return `the API had an error (HTTP ${status})`;
  return 'the call couldn’t be made';
}

/** First try deterministic; retries add a little variation, or they'd repeat the same answer. */
const atAttempt = (ai: OpenAiConfig, attempt: number): OpenAiConfig => (attempt === 0 ? ai : { ...ai, temperature: Math.min(0.2 * attempt, 0.8) });

async function withRetries<T>(fn: (attempt: number) => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      last = error;
    }
  }
  throw last;
}

interface ImportFailure {
  url: string;
  message: string;
  /** Worth retrying later (timeouts, network errors, 429/5xx), as opposed to a bad or unsupported link. */
  transient: boolean;
}

interface ImportedApi {
  url: string;
  title: string;
  host: string;
  endpoints: number;
  withExamples: number;
  /** Pasted as a request URL and matched to this API page. */
  fromRequestUrl?: string;
  /** Pasted as a request URL with no known API page: only usable as one reference endpoint. */
  needsPage?: boolean;
}

type SourceTest = { name: string; passed: boolean; detail?: string };
type MappedSource = {
  ep: any;
  status: 'mapped';
  mapping: AiProposal['mapping'];
  sampleInput: Record<string, string>;
  confidence: number;
  example: unknown;
  pathTemplate: string | null;
  attempts: number;
};
type MapResult = MappedSource | { ep: any; status: 'needs_sample' } | { ep: any; status: 'invalid'; tests: SourceTest[] };

/** Run fn over items with at most `limit` in flight, preserving order. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

@Controller('control/quickstart')
@UseGuards(SessionGuard)
export class QuickstartController implements OnApplicationBootstrap {
  constructor(
    private readonly db: Db,
    private readonly functions: FunctionsController,
    private readonly core: GatewayCore,
  ) {}

  /**
   * Start building a group's functions in the background (onboarding: the
   * customer adds the code snippet meanwhile). With `links` (what the
   * customer pasted), the job first crawls each API page, quietly retrying
   * pages that fail, then builds from whatever it could read. Poll
   * GET /control/groups/:id for build_status. In-process for now (resumed on
   * restart); production needs a job queue.
   */
  @Post('build')
  @HttpCode(202)
  async build(@CurrentSession() s: Session, @Body() body: unknown) {
    const input = parse(BuildBody, body);
    if (input.links) {
      const conns = await this.connections(s);
      if (!Object.keys(conns).length) throw new ApiError(400, 'key_required', 'Add a platform key first');
      // A link to a platform without a key can't be read or called: say so now, not after a failed build.
      const missing = [...new Set(input.links.map(linkMarketplace).filter((m): m is Marketplace => Boolean(m) && !conns[m!]))];
      if (missing.length) {
        const names = missing.map((m) => MARKETPLACE_NAMES[m] ?? m);
        throw new ApiError(400, 'key_required', `Connect ${names.join(' and ')} first: some of your links are ${names.join(' and ')} pages.`);
      }
    }
    const group = await this.db.one(
      `update groups set build_status = 'building', build_error = null, build_started_at = now(), build_finished_at = null, build_total = null, build_notes = '[]'::jsonb, pending_links = $3
        where id = $1 and workspace_id = $2 and deleted_at is null and (build_status is distinct from 'building' or build_started_at < now() - interval '30 minutes')
        returning id`,
      [input.groupId, s.workspaceId, input.links ?? null],
    );
    if (!group) {
      const exists = await this.db.one(`select build_status from groups where id = $1 and workspace_id = $2 and deleted_at is null`, [
        input.groupId,
        s.workspaceId,
      ]);
      if (!exists) throw new ApiError(404, 'not_found', 'Group not found');
      return { status: exists.build_status }; // already building
    }
    void this.runBuild(s, input).catch(() => undefined);
    return { status: 'building' };
  }

  /** Builds interrupted by a restart pick up where the customer left them (links are kept on the group). */
  async onApplicationBootstrap() {
    const stuck = await this.db.many(
      `select g.id, g.workspace_id, g.pending_links, u.id as user_id, u.public_id, m.role
         from groups g join users u on u.public_id = g.owner_namespace_id
         join memberships m on m.user_id = u.id and m.workspace_id = g.workspace_id
        where g.build_status = 'building' and g.deleted_at is null`,
    );
    for (const g of stuck) {
      const s: Session = { userId: g.user_id, workspaceId: g.workspace_id, publicId: g.public_id, role: g.role };
      await this.db.many(`update groups set build_started_at = now() where id = $1`, [g.id]);
      void this.runBuild(s, { groupId: g.id, links: g.pending_links ?? undefined }).catch(() => undefined);
    }
  }

  /** Crawl the pasted links, retrying pages that failed for a passing reason; returns the API pages that can be built from. */
  private async crawlLinks(s: Session, links: string[]): Promise<{ pages: string[]; skipped: Array<{ url: string; message: string }> }> {
    const conns = await this.connections(s);
    if (!Object.keys(conns).length) throw new Error('Add a platform key first');
    const pages = new Set<string>();
    const skipped: Array<{ url: string; message: string }> = [];
    let remaining = [...new Set(links)];
    for (let attempt = 0; attempt < MAX_ATTEMPTS && remaining.length; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, CRAWL_BACKOFF_MS[attempt - 1]));
      const { apis, errors } = await this.importLinks(s, conns, remaining);
      // A request URL with no known API page has no docs to build from, so it isn't counted.
      for (const a of apis) if (!a.needsPage) pages.add(a.url);
      remaining = errors.filter((e) => e.transient).map((e) => e.url);
      for (const e of errors) if (!e.transient || attempt === MAX_ATTEMPTS - 1) skipped.push({ url: e.url, message: e.message });
    }
    return { pages: [...pages], skipped };
  }

  /**
   * Endpoints whose docs show no example response get one real call with the customer's key (they agreed
   * to one call per such endpoint), and the response becomes their example. An endpoint tried in the last
   * day isn't called again, so a resumed or repeated build doesn't spend more of the customer's quota.
   */
  private async sampleMissingExamples(s: Session, urls: string[]): Promise<{ tried: number; got: number; problem?: string }> {
    const rows = await this.db.many(
      `select e.id, e.name, e.method, e.base_url, e.path, e.static_headers, e.sample_request, e.doc, e.connection_id, c.marketplace
         from endpoints e join connections c on c.id = e.connection_id and c.status not in ('revoked', 'invalid')
        where e.workspace_id = $1 and e.removed_at is null and e.listing_url = any($2)
          and not (e.doc ? 'responseExample')
          and c.marketplace in ('rapidapi', 'zyla', 'apimarket')
          and (e.doc->'sampleCall'->>'at' is null or (e.doc->'sampleCall'->>'at')::timestamptz < now() - interval '1 day')`,
      [s.workspaceId, urls.map((u) => u.replace(/\/+$/, ''))],
    );
    const callable = rows.filter((r) => connectorFor(r.marketplace)?.canDispatch());
    let got = 0;
    let tried = 0;
    const problems: string[] = [];
    const lowOn = new Set<string>(); // connections whose plan is close to its quota
    const send = async (ep: any, req: NonNullable<ReturnType<typeof buildSampleRequest>>) => {
      let res = await this.core.sendWithConnection(ep.connection_id, req, SAMPLE_TIMEOUT_MS);
      if (res.status === 429) {
        // Too fast for the plan: wait as asked (within reason) and try once more.
        await new Promise((r) => setTimeout(r, Math.min(res.retryAfterMs ?? 3_000, 10_000)));
        res = await this.core.sendWithConnection(ep.connection_id, req, SAMPLE_TIMEOUT_MS);
      }
      const left = quotaRemaining(res.quotaHeaders);
      if (left !== null && left <= SAMPLE_QUOTA_RESERVE) lowOn.add(ep.connection_id);
      return res;
    };
    for (const [i, ep] of callable.entries()) {
      if (lowOn.has(ep.connection_id)) {
        problems.push('your plan is close to its request quota, so ark3 stopped making test calls');
        continue;
      }
      if (i) await new Promise((r) => setTimeout(r, SAMPLE_GAP_MS));
      const missing = ((ep.doc?.params ?? []) as Array<{ name: string; required: boolean; example?: string }>).filter(
        (p) => p.required && p.example === undefined,
      );
      const req = missing.length ? null : buildSampleRequest(ep);
      let outcome: { status: number | null; note: string; transient?: boolean };
      if (!req) {
        outcome = { status: null, note: `needs an example value for ${missing.map((p) => p.name).join(', ') || 'its path'}` };
      } else {
        tried++;
        const res = await send(ep, req);
        await audit(this.db, s, 'endpoint.sample_call', ep.id, { status: res.status || null, consented: true, via: 'build' });
        if (res.status >= 200 && res.status < 300 && hasData(res.json)) {
          got++;
          await this.db.many(
            `update endpoints set doc = doc || jsonb_build_object('responseExample', $2::jsonb, 'exampleSource', 'live_call', 'sampleCall', $3::jsonb) where id = $1`,
            [ep.id, JSON.stringify(trimExample(res.json)), JSON.stringify({ at: new Date().toISOString(), status: res.status })],
          );
          continue;
        }
        outcome = {
          status: res.status || null,
          note: sampleProblem(res.status, res.failure, MARKETPLACE_NAMES[ep.marketplace as Marketplace]),
          transient: res.status === 429 || res.status >= 500 || res.status === 0,
        };
      }
      problems.push(outcome.note);
      // A passing problem (rate limit, timeout, network) is tried again by the next build; a definite answer isn't, for a day.
      if (outcome.transient) continue;
      await this.db.many(`update endpoints set doc = doc || jsonb_build_object('sampleCall', $2::jsonb) where id = $1`, [
        ep.id,
        JSON.stringify({ at: new Date().toISOString(), status: outcome.status, note: outcome.note }),
      ]);
    }
    // The most common reason, which is usually the same for every endpoint of an API (e.g. not subscribed).
    const counts = new Map<string, number>();
    for (const p of problems) counts.set(p, (counts.get(p) ?? 0) + 1);
    const problem = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { tried, got, ...(problem ? { problem } : {}) };
  }

  private async saveNotes(groupId: string, notes: string[]) {
    await this.db.many(`update groups set build_notes = $2 where id = $1`, [groupId, JSON.stringify(notes.slice(0, 20))]);
  }

  /** The API pages behind a group's sources (a rebuild without new links builds from these). */
  private async groupListingUrls(groupId: string): Promise<string[]> {
    const rows = await this.db.many(
      `select distinct e.listing_url from endpoints e
        where e.removed_at is null and e.listing_url is not null and e.provider_id in (
          select e2.provider_id from group_sources gs join endpoints e2 on e2.id = gs.endpoint_id where gs.group_id = $1 and gs.enabled)`,
      [groupId],
    );
    return rows.map((r) => r.listing_url as string);
  }

  private async runBuild(s: Session, input: { groupId: string; urls?: string[]; links?: string[] }) {
    try {
      let urls = input.urls;
      const notes: string[] = [];
      if (input.links) {
        const crawled = await this.crawlLinks(s, input.links);
        urls = crawled.pages;
        for (const k of crawled.skipped) notes.push(`Skipped ${k.url}: ${k.message}`);
        await this.saveNotes(input.groupId, notes);
        if (!urls.length) {
          throw new Error(
            crawled.skipped.length ? `We couldn’t read any of your API pages. ${crawled.skipped[0].message}.` : 'We couldn’t read any of your API pages yet.',
          );
        }
      }
      // Endpoints without a documented example response get one real call to learn what they return.
      const scope = urls ?? (await this.groupListingUrls(input.groupId));
      if (scope.length) {
        const sampled = await this.sampleMissingExamples(s, scope);
        if (sampled.tried) {
          notes.push(
            `Made ${sampled.tried} test call${sampled.tried === 1 ? '' : 's'} with your key for endpoints whose docs show no example response; ${sampled.got} returned data.` +
              (sampled.problem && sampled.got < sampled.tried ? ` Most of the others: ${sampled.problem}.` : ''),
          );
          await this.saveNotes(input.groupId, notes);
        }
        // Nothing to map against: stop now rather than designing functions that can't be built.
        const usable = await this.db.one(
          `select count(*)::int as n from endpoints where workspace_id = $1 and removed_at is null and listing_url = any($2) and doc ? 'responseExample'`,
          [s.workspaceId, scope.map((u) => u.replace(/\/+$/, ''))],
        );
        if (!usable?.n) {
          throw new Error(
            sampled.problem
              ? `None of your APIs’ docs show an example response, and the test calls didn’t return one: ${sampled.problem}.`
              : 'None of your APIs’ docs show an example response, so there’s nothing to build functions from yet.',
          );
        }
      }
      let saved = 0;
      // Each function is saved as soon as it's built, so they appear while the rest keep building.
      await this.designGroup(s, { groupId: input.groupId, urls }, async (f) => {
        const sources = ((f.sources as Array<{ groupSourceId: string; status: string }>) ?? []).filter((x) => x.status === 'valid');
        if (!sources.length) return;
        try {
          await this.functions.createDraft(s, input.groupId, {
            operation: f.operation,
            groupSourceIds: sources.map((x) => x.groupSourceId),
            exampleInput: f.exampleInput,
          });
          saved++;
        } catch {
          // e.g. a rebuild produced a different contract for an existing function: keep the existing one.
        }
      });
      const have = await this.db.one(`select count(*)::int as n from group_functions where group_id = $1`, [input.groupId]);
      if (!saved && !have?.n) throw new Error('None of your APIs could be mapped to a function yet.');
      await this.db.many(`update groups set build_status = 'ready', build_finished_at = now(), pending_links = null where id = $1`, [input.groupId]);
    } catch (error) {
      const message = error instanceof ApiError ? String((error.getResponse() as any)?.error?.message ?? error.message) : (error as Error).message;
      await this.db.many(
        `update groups set build_status = 'failed', build_error = $2, build_finished_at = now(), pending_links = null where id = $1`,
        [input.groupId, message.slice(0, 500)],
      );
    }
  }

  @Post('import')
  @HttpCode(200)
  async import(@CurrentSession() s: Session, @Body() body: unknown) {
    const input = parse(ImportBody, body);
    if (input.rapidApiKey) await this.saveKey(s, 'rapidapi', 'RapidAPI', input.rapidApiKey);
    if (input.zylaApiKey) await this.saveKey(s, 'zyla', 'Zyla API Hub', input.zylaApiKey);
    if (input.apiMarketKey) await this.saveKey(s, 'apimarket', 'API.market', input.apiMarketKey);
    const conns = await this.connections(s);
    if (!Object.keys(conns).length) throw new ApiError(400, 'key_required', 'Add a platform key first');

    const { apis, errors } = await this.importLinks(s, conns, input.urls);
    await audit(this.db, s, 'quickstart.imported', Object.values(conns)[0], { apis: apis.length, errors: errors.length });
    return { apis, errors: errors.map(({ url, message }) => ({ url, message })) };
  }

  /** The workspace's active connection per marketplace (the oldest, if there are several). */
  private async connections(s: Session): Promise<Partial<Record<Marketplace, string>>> {
    const rows = await this.db.many(
      `select distinct on (marketplace) marketplace, id from connections
        where workspace_id = $1 and status <> 'revoked' and marketplace in ('rapidapi', 'zyla', 'apimarket') order by marketplace, created_at`,
      [s.workspaceId],
    );
    return Object.fromEntries(rows.map((r) => [r.marketplace, r.id]));
  }

  /** Add the marketplace key, or replace it if one is already connected. */
  private async saveKey(s: Session, marketplace: Marketplace, label: string, secret: string) {
    const key = loadConfig().devSecretsKey!;
    const existing = (await this.connections(s))[marketplace];
    let id = existing;
    if (existing) {
      await this.db.many(`update connections set secret_ciphertext = $2, secret_hint = $3, status = 'unverified' where id = $1`, [
        existing,
        sealSecret(secret, key),
        secretHint(secret),
      ]);
    } else {
      id = (
        await this.db.one(
          `insert into connections (workspace_id, marketplace, label, secret_ciphertext, secret_hint, status) values ($1,$2,$3,$4,$5,'unverified') returning id`,
          [s.workspaceId, marketplace, label, sealSecret(secret, key), secretHint(secret)],
        )
      ).id;
    }
    await audit(this.db, s, 'connection.created', id!, { marketplace, via: 'quickstart' });
  }

  /** Import API pages (and request URLs) into the workspace. Never throws for one bad link; each failure says whether a retry could help. */
  private async importLinks(
    s: Session,
    conns: Partial<Record<Marketplace, string>>,
    urls: string[],
  ): Promise<{ apis: ImportedApi[]; errors: ImportFailure[] }> {
    const apis: ImportedApi[] = [];
    const errors: ImportFailure[] = [];
    // API pages first, so a request URL pasted alongside its page is matched to it.
    const parsed = [...new Set(urls)].map((url) => {
      try {
        return { url, link: parseZylaLink(url) ?? parseApiMarketLink(url) ?? parseLink(url) };
      } catch (error) {
        return { url, error: error instanceof ListingError ? error.message : 'Couldn’t read this link' };
      }
    });
    parsed.sort((a, b) => Number(a.link?.kind === 'host') - Number(b.link?.kind === 'host'));
    for (const { url, link, error: parseError } of parsed) {
      try {
        if (!link) throw new ListingError(parseError ?? 'Couldn’t read this link');
        const marketplace: Marketplace = link.kind === 'zyla' ? 'zyla' : link.kind === 'apimarket' ? 'apimarket' : 'rapidapi';
        const connId = conns[marketplace];
        if (!connId)
          throw new ListingError(`Add your ${{ zyla: 'Zyla', apimarket: 'API.market', rapidapi: 'RapidAPI' }[marketplace as string]} key first`);
        if (link.kind === 'host') {
          apis.push((await this.matchRequestUrlToPage(s, connId, link)) ?? (await this.importRequestUrl(s, connId, link)));
          continue;
        }
        const listing =
          link.kind === 'zyla'
            ? await fetchZylaListing(link)
            : link.kind === 'apimarket'
              ? await politely(() => fetchApiMarketListing(link))
              : await fetchListing(link.url);
        // RapidAPI routes by the X-RapidAPI-Host header; Zyla calls go straight to zylalabs.com/api/...
        const staticHeaders = marketplace === 'rapidapi' ? { 'X-RapidAPI-Host': listing.host } : {};
        const provider = await this.db.one(
          `insert into providers (workspace_id, supplier, failure_domain) values ($1,$2,$2)
           on conflict (workspace_id, supplier) do update set supplier = excluded.supplier returning id`,
          [s.workspaceId, listing.owner],
        );
        for (const e of listing.endpoints) {
          const exists = await this.db.one(
            `select id from endpoints where connection_id = $1 and base_url = $2 and path = $3 and method = $4 and removed_at is null`,
            [connId, `https://${listing.host}`, e.route, e.method],
          );
          const doc = { summary: e.name, description: e.description, params: e.params, responseExample: e.responseExample };
          if (exists) {
            // Keep an example learned from a test call (and when it was made) unless the docs now show one.
            await this.db.many(
              `update endpoints set
                 doc = (jsonb_strip_nulls(jsonb_build_object(
                          'responseExample', case when doc->>'exampleSource' = 'live_call' then doc->'responseExample' end,
                          'exampleSource', doc->'exampleSource',
                          'sampleCall', doc->'sampleCall')) || $2::jsonb)
                       - case when $2::jsonb ? 'responseExample' then 'exampleSource' else '' end,
                 sample_request = $3, listing_url = coalesce(listing_url, $4)
               where id = $1`,
              [
              exists.id,
              doc,
              sampleRequestFor(e),
              listing.url,
            ]);
            continue;
          }
          await this.db.many(
            `insert into endpoints (workspace_id, connection_id, provider_id, name, method, base_url, path, static_headers, sample_request, doc, listing_url)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
            [
              s.workspaceId,
              connId,
              provider.id,
              `${listing.title} · ${e.name}`.slice(0, 120),
              e.method,
              `https://${listing.host}`,
              e.route,
              staticHeaders,
              sampleRequestFor(e),
              doc,
              listing.url,
            ],
          );
        }
        // Report the link this API is stored under (the first form it was imported with). By provider, not
        // host: every Zyla API shares zylalabs.com.
        const stored = await this.db.one(
          `select listing_url from endpoints where connection_id = $1 and provider_id = $2 and listing_url is not null and removed_at is null limit 1`,
          [connId, provider.id],
        );
        apis.push({
          url: stored?.listing_url ?? listing.url,
          title: listing.title,
          host: listing.host,
          endpoints: listing.endpoints.length,
          withExamples: listing.endpoints.filter((e) => e.responseExample !== undefined).length,
        });
      } catch (error) {
        errors.push({
          url,
          message: error instanceof ListingError ? error.message : 'Couldn’t import this API',
          transient: error instanceof ListingError ? error.transient : true,
        });
      }
    }
    return { apis, errors };
  }

  /**
   * A request URL whose API page has been imported (in this paste or before):
   * use the page, which has every endpoint with docs and examples. The request
   * URL only contributes its query values as an example request for the
   * endpoint it calls, if that endpoint has none.
   */
  private async matchRequestUrlToPage(s: Session, connectionId: string, link: Extract<ParsedLink, { kind: 'host' }>): Promise<ImportedApi | null> {
    const page = await this.db.one(
      `select listing_url, count(*)::int as endpoints, count(*) filter (where doc ? 'responseExample')::int as with_examples
         from endpoints where workspace_id = $1 and connection_id = $2 and base_url = $3 and removed_at is null
          and listing_url like 'https://rapidapi.com/%'
        group by listing_url limit 1`,
      [s.workspaceId, connectionId, link.url],
    );
    if (!page) return null;
    if (Object.keys(link.query).length) {
      await this.db.many(
        `update endpoints set sample_request = $4
          where workspace_id = $1 and base_url = $2 and path = $3 and method = 'GET' and removed_at is null
            and (sample_request is null or sample_request->'query' = '{}'::jsonb)`,
        [s.workspaceId, link.url, link.path, { query: link.query, pathParams: {} }],
      );
    }
    // A reference endpoint stored from this request URL before its page was known is now redundant.
    await this.db.many(
      `update endpoints set removed_at = now() where workspace_id = $1 and base_url = $2 and listing_url = $2 and removed_at is null`,
      [s.workspaceId, link.url],
    );
    return {
      url: page.listing_url,
      title: link.host.replace(/\.p\.rapidapi\.com$/, ''),
      host: link.host,
      endpoints: page.endpoints,
      withExamples: page.with_examples,
      fromRequestUrl: link.url,
    };
  }

  /**
   * A *.p.rapidapi.com request URL (e.g. copied from code or the playground):
   * no listing page to read, but it is a working example request. It becomes
   * one endpoint, mapped later from a single consented test request.
   */
  private async importRequestUrl(s: Session, connectionId: string, link: Extract<ParsedLink, { kind: 'host' }>) {
    const label = link.host.replace(/\.p\.rapidapi\.com$/, '');
    // Same host as an API imported from its listing? Then it's the same provider.
    const known = await this.db.one(`select provider_id from endpoints where workspace_id = $1 and base_url = $2 and removed_at is null limit 1`, [
      s.workspaceId,
      link.url,
    ]);
    const providerId =
      known?.provider_id ??
      (
        await this.db.one(
          `insert into providers (workspace_id, supplier, failure_domain) values ($1,$2,$2)
           on conflict (workspace_id, supplier) do update set supplier = excluded.supplier returning id`,
          [s.workspaceId, label],
        )
      )?.id;
    const exists = await this.db.one(
      `select id from endpoints where connection_id = $1 and base_url = $2 and path = $3 and method = 'GET' and removed_at is null`,
      [connectionId, link.url, link.path],
    );
    const doc = {
      summary: `GET ${link.path}`,
      description: 'Added from a request URL; this API has no published docs on ark3.',
      params: Object.entries(link.query).map(([name, example]) => ({ name, in: 'query', required: true, description: '', example })),
    };
    const sample = { query: link.query, pathParams: {} };
    if (exists) {
      await this.db.many(`update endpoints set sample_request = $2, doc = coalesce(doc, $3), listing_url = coalesce(listing_url, $4) where id = $1`, [
        exists.id,
        sample,
        doc,
        link.url,
      ]);
    } else {
      await this.db.many(
        `insert into endpoints (workspace_id, connection_id, provider_id, name, method, base_url, path, static_headers, sample_request, doc, listing_url)
         values ($1,$2,$3,$4,'GET',$5,$6,$7,$8,$9,$10)`,
        [
          s.workspaceId,
          connectionId,
          providerId,
          `${label} · GET ${link.path}`.slice(0, 120),
          link.url,
          link.path,
          { 'X-RapidAPI-Host': link.host },
          sample,
          doc,
          link.url,
        ],
      );
    }
    // ark3 can't look up a request URL's page on its own yet, so this API stays a single reference endpoint until its page is added.
    return { url: link.url, title: label, host: link.host, endpoints: 1, withExamples: 0, needsPage: true };
  }

  @Post('design')
  @HttpCode(200)
  async design(@CurrentSession() s: Session, @Body() body: unknown) {
    return this.designGroup(s, parse(DesignBody, body));
  }

  /**
   * Plan every function across the imported APIs, then build each one
   * (contract, then one mapping per serving endpoint, all validated against
   * documented examples). `onFunction` is called as each function finishes,
   * so the background build can save it straight away.
   */
  private async designGroup(
    s: Session,
    input: z.infer<typeof DesignBody>,
    onFunction?: (f: Record<string, unknown>) => Promise<void>,
  ): Promise<{ group: Record<string, unknown>; functions: Array<Record<string, unknown>>; notes: string }> {
    const ai = openAiConfig();
    if (!ai) throw new ApiError(422, 'ai_not_configured', 'AI isn’t configured on this server (OPENAI_API_KEY is not set).');
    const rows = await this.db.many(
      `select e.id, e.name, e.method, e.path, e.doc, e.listing_url, e.sample_request, p.supplier
         from endpoints e join providers p on p.id = e.provider_id
        where e.workspace_id = $1 and e.removed_at is null and e.listing_url is not null
          and ($2::text[] is null or e.listing_url = any($2))
          -- A rebuild without links: only APIs connected to this group (any enabled source), including their unused endpoints.
          and ($2::text[] is not null or $3::uuid is null or e.provider_id in (
                select e2.provider_id from group_sources gs join endpoints e2 on e2.id = gs.endpoint_id where gs.group_id = $3 and gs.enabled))`,
      [s.workspaceId, input.urls ? input.urls.map((u) => u.replace(/\/+$/, '')) : null, input.groupId ?? null],
    );
    if (!rows.length) throw new ApiError(422, 'nothing_imported', 'Import your API links first');

    // Rebuilding a group keeps the functions it already has: their endpoints stay out of the plan, and new
    // endpoints can only join them as extra providers (their contracts are kept) or become new functions.
    const existingFns: Array<{ slug: string; operation: string; operation_version: string; title: string | null }> = input.groupId
      ? await this.db.many(
          `select gf.slug, gf.operation, gf.operation_version, co.title
             from group_functions gf left join custom_operations co on co.workspace_id = $2 and co.slug = gf.operation and co.version = gf.operation_version
            where gf.group_id = $1`,
          [input.groupId, s.workspaceId],
        )
      : [];
    const claimed = new Set(
      input.groupId
        ? (
            await this.db.many(
              `select distinct gs.endpoint_id from function_candidates fc join group_functions gf on gf.id = fc.function_id
                 join group_sources gs on gs.id = fc.group_source_id where gf.group_id = $1`,
              [input.groupId],
            )
          ).map((r) => r.endpoint_id as string)
        : [],
    );
    // An endpoint with no example response (documented or from a test call) can't be mapped, so it isn't planned for.
    const unclaimed = rows.filter((r) => !claimed.has(r.id) && r.doc?.responseExample !== undefined);

    const refs = new Map<string, (typeof rows)[number]>();
    const endpoints: DesignEndpoint[] = unclaimed.map((r, i) => {
      const ref = `e${i + 1}`;
      refs.set(ref, r);
      return {
        ref,
        api: r.supplier,
        method: r.method,
        route: r.path,
        name: r.doc?.summary ?? r.name,
        description: r.doc?.description ?? '',
        params: (r.doc?.params ?? []).map((p: any) => ({ name: p.name, in: p.in, required: p.required, example: p.example })),
        responseExample: r.doc?.responseExample,
      };
    });
    const byRef = new Map(endpoints.map((e) => [e.ref, e]));

    let plan: Plan;
    try {
      plan = endpoints.length
        ? await withRetries((attempt) =>
            planFunctions(
              atAttempt(ai, attempt),
              endpoints,
              existingFns.map((f) => ({ slug: f.slug, title: f.title ?? f.slug })),
            ),
          )
        : { groupName: 'My APIs', domain: 'data', functions: [], notes: 'Every imported endpoint already serves a function.' };
    } catch (error) {
      throw new ApiError(502, 'ai_unavailable', (error as Error).message, true);
    }

    // Use the customer's existing group, or create one (AI-suggested name unless given; unique slug).
    let group: { id: string; slug: string; display_name: string };
    if (input.groupId) {
      const existing = await this.db.one(`select id, slug, display_name from groups where id = $1 and workspace_id = $2 and deleted_at is null`, [
        input.groupId,
        s.workspaceId,
      ]);
      if (!existing) throw new ApiError(404, 'not_found', 'Group not found');
      group = existing;
    } else {
      const displayName = input.displayName ?? plan.groupName;
      let slug = slugify(displayName) || 'my-apis';
      for (
        let n = 2;
        await this.db.one(`select 1 from groups where owner_namespace_id = $1 and slug = $2 and deleted_at is null`, [s.publicId, slug]);
        n++
      ) {
        slug = `${slugify(displayName)}-${n}`;
      }
      group = (await this.db.one(
        `insert into groups (workspace_id, owner_namespace_id, display_name, slug, policy) values ($1,$2,$3,$4,$5) returning id, slug, display_name`,
        [s.workspaceId, s.publicId, displayName, slug, JSON.stringify(DEFAULT_POLICY)],
      ))!;
    }

    // Onboarding shows "N functions being built" from this while they're saved one by one.
    await this.db.many(`update groups set build_total = $2 where id = $1`, [
      group.id,
      existingFns.length + plan.functions.filter((f) => !f.existing).length,
    ]);
    const functions = await mapLimit(plan.functions, FUNCTION_CONCURRENCY, async (f) => {
      const eps = f.endpointRefs.map((r) => byRef.get(r)!);
      const existing = f.existing ? existingFns.find((x) => x.slug === f.slug) : undefined;
      const result = existing
        ? await this.extendFunction(s, ai, group.id, existing, eps, refs)
        : await this.buildFunction(s, ai, plan.domain, group.id, f, eps, refs);
      if (onFunction && result.operation) await onFunction(result);
      return result;
    });
    await audit(this.db, s, 'quickstart.designed', group.id, { functions: functions.length, model: ai.model });
    return { group: { ...group, base_url: `${loadConfig().gatewayPublicUrl}/${s.publicId}/${group.slug}` }, functions, notes: plan.notes };
  }

  /** One function: its contract, then a validated mapping per serving endpoint (each with up to MAX_ATTEMPTS tries). */
  private async buildFunction(
    s: Session,
    ai: OpenAiConfig,
    domain: string,
    groupId: string,
    f: PlannedFunction,
    designEndpoints: DesignEndpoint[],
    refs: Map<string, any>,
  ): Promise<Record<string, unknown>> {
    const fnSlug = f.slug;
    let contract: Contract;
    try {
      contract = await withRetries((attempt) => designContract(atAttempt(ai, attempt), f, designEndpoints));
    } catch (error) {
      return { functionSlug: fnSlug, title: f.title, error: `Skipped: ${(error as Error).message}`, sources: [] };
    }
    // Normalise the AI's draft contract: flat element names, at least one required input.
    const inputs = contract.input.map((i) => ({
      name: i.name,
      description: i.description.slice(0, 300),
      example: String(i.example).slice(0, 300),
      required: i.required,
    }));
    if (inputs.length && !inputs.some((i) => i.required)) inputs[0].required = true;
    const provisional: CustomOperationRow = {
      slug: `${domain}.${fnSlug}`,
      version: '1.0',
      title: f.title,
      function_slug: fnSlug,
      input: inputs,
      // Everything optional while mapping; required-ness is decided from what the APIs actually return.
      // A field the AI nests under another output (e.g. under a list) can't be expressed, so it's dropped.
      output: contract.output
        .filter((o) => !nestedUnderField(o.path, contract.output))
        .map((o) => ({
          path: o.path,
          type: o.type,
          required: false,
          description: o.description.slice(0, 300),
          ...(o.itemFields
            ? { itemFields: o.itemFields.map((it) => ({ ...it, path: it.path.replace(/\./g, '_').slice(0, 41), required: false })) }
            : {}),
        })),
    };
    // Never shadow a built-in operation (e.g. the demo instagram.get_profile). Only the internal operation name
    // moves aside; the function keeps its name, which only has to be unique within the group.
    if (getOperation(provisional.slug, provisional.version) || latestOperation(provisional.slug)) {
      provisional.slug = `${domain}_api.${fnSlug}`;
    }
    const problems = validateCustomOperation(provisional);
    if (problems.length) return { functionSlug: fnSlug, title: f.title, error: `Skipped: ${problems.slice(0, 3).join('; ')}`, sources: [] };
    const provisionalOp = hydrateCustomOperation(provisional);

    // Map each serving endpoint against its documented example (no upstream calls).
    const eps: any[] = designEndpoints.map((d) => refs.get(d.ref)).filter(Boolean);
    const mapped = await mapLimit(eps, 4, (ep) => this.mapEndpoint(ai, ep, provisionalOp));

    // Required = returned by every API that could be mapped (honest contract).
    const ok = mapped.filter((m): m is MappedSource => m.status === 'mapped');
    const mappedBy = (path: string) => ok.filter((m) => m.mapping.response.fields.some((x) => x.to === path)).length;
    const elementMappedBy = (list: string, el: string) =>
      ok.filter((m) => m.mapping.response.fields.some((x) => x.to === list && (x.each ?? []).some((e) => e.to === el))).length;
    const row: CustomOperationRow = {
      ...provisional,
      output: provisional.output
        .filter((o) => mappedBy(o.path) > 0 || ok.length === 0)
        .map((o) => ({
          ...o,
          required: ok.length > 0 && mappedBy(o.path) === ok.length,
          ...(o.itemFields
            ? { itemFields: o.itemFields.map((it) => ({ ...it, required: ok.length > 0 && elementMappedBy(o.path, it.path) === ok.length })) }
            : {}),
        })),
    };
    if (!row.output.length) {
      return { functionSlug: fnSlug, title: f.title, error: 'Skipped: none of your APIs returned usable fields for this function', sources: [] };
    }
    // Mapped everywhere can still be empty in one API's example: then it isn't required either.
    for (let pass = 0; pass < 8; pass++) {
      const trial = hydrateCustomOperation(row);
      let relaxed = false;
      for (const m of ok) {
        const tests = testMapping(trial, {
          operation: trial.slug,
          operationVersion: trial.version,
          mapping: m.mapping,
          fixture: { input: m.sampleInput, response: m.example },
          provenance: { kind: 'ai' },
        });
        const detail = tests.find((t) => !t.passed)?.detail ?? '';
        const hit = /([a-z0-9_.]+?)(?:\[\d+\]\.([a-z0-9_]+))? is required/.exec(detail);
        if (!hit) continue;
        row.output = row.output.map((o) =>
          hit[2] && o.path === hit[1] && o.itemFields
            ? { ...o, itemFields: o.itemFields.map((it) => (it.path === hit[2] ? { ...it, required: false } : it)) }
            : !hit[2] && o.path === hit[1]
              ? { ...o, required: false }
              : o,
        );
        relaxed = true;
      }
      if (!relaxed) break;
    }
    // Reuse an identical existing definition, otherwise add a new version.
    const existing = await this.db.many(
      `select version, input, output from custom_operations where workspace_id = $1 and slug = $2 order by created_at`,
      [s.workspaceId, row.slug],
    );
    const same = existing.find(
      (e) => JSON.stringify(e.input) === JSON.stringify(row.input) && JSON.stringify(e.output) === JSON.stringify(row.output),
    );
    if (same) row.version = same.version;
    else {
      if (existing.length) row.version = `1.${existing.length}`;
      await this.db.many(
        `insert into custom_operations (workspace_id, slug, version, title, function_slug, input, output, provenance) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          s.workspaceId,
          row.slug,
          row.version,
          row.title,
          row.function_slug,
          JSON.stringify(row.input),
          JSON.stringify(row.output),
          { kind: 'ai', model: ai.model, promptVersion: DESIGN_PROMPT_VERSION },
        ],
      );
    }
    const op = hydrateCustomOperation(row);

    const { sources, firstSample } = await this.saveSources(ai, op, groupId, mapped);

    const exampleInput = Object.fromEntries(op.input.filter((i) => i.required !== false).map((i) => [i.name, firstSample?.[i.name] ?? i.example]));
    return {
      operation: op.slug,
      operationVersion: op.version,
      functionSlug: fnSlug,
      title: op.title,
      description: f.description,
      input: row.input,
      output: row.output,
      exampleInput: validateInput(op, exampleInput).ok
        ? exampleInput
        : Object.fromEntries(op.input.filter((i) => i.required !== false).map((i) => [i.name, i.example])),
      sources,
    };
  }

  /**
   * A function with an existing contract (from an earlier build) gets new endpoints as extra providers:
   * each is mapped against that contract and only kept if it passes the same checks.
   */
  private async extendFunction(
    s: Session,
    ai: OpenAiConfig,
    groupId: string,
    fn: { slug: string; operation: string; operation_version: string },
    designEndpoints: DesignEndpoint[],
    refs: Map<string, any>,
  ): Promise<Record<string, unknown>> {
    const op = (await loadCatalog(this.db, s.workspaceId)).get(fn.operation, fn.operation_version);
    if (!op) return { functionSlug: fn.slug, error: 'Skipped: this function’s contract wasn’t found', sources: [] };
    const eps: any[] = designEndpoints.map((d) => refs.get(d.ref)).filter(Boolean);
    const mapped = await mapLimit(eps, 4, (ep) => this.mapEndpoint(ai, ep, op));
    const { sources } = await this.saveSources(ai, op, groupId, mapped);
    return { operation: op.slug, operationVersion: op.version, functionSlug: fn.slug, title: op.title, extended: true, sources };
  }

  /** Add each mapped endpoint to the group, test its mapping against the function's contract and keep it as the endpoint's draft. */
  private async saveSources(ai: OpenAiConfig, op: OperationDefinition, groupId: string, mapped: MapResult[]) {
    const sources: Array<Record<string, unknown>> = [];
    let firstSample: Record<string, string> | undefined;
    for (const m of mapped) {
      const gs = await this.db.one(
        `insert into group_sources (group_id, endpoint_id) values ($1,$2) on conflict (group_id, endpoint_id) do update set enabled = true returning id`,
        [groupId, m.ep.id],
      );
      const base = { groupSourceId: gs.id, endpointName: m.ep.name, api: m.ep.supplier };
      if (m.status !== 'mapped') {
        sources.push({ ...base, status: m.status, tests: m.status === 'invalid' ? m.tests : [] });
        continue;
      }
      if (m.pathTemplate && m.pathTemplate !== m.ep.path && /^\/[A-Za-z0-9._~\-/{}%]*$/.test(m.pathTemplate)) {
        await this.db.many(`update endpoints set path = $2 where id = $1`, [m.ep.id, m.pathTemplate]);
      }
      const fixture = { input: m.sampleInput, response: m.example };
      const tests = testMapping(op, { operation: op.slug, operationVersion: op.version, mapping: m.mapping, fixture, provenance: { kind: 'ai' } });
      tests.push({
        name: 'AI confidence',
        passed: m.confidence >= MIN_CONFIDENCE,
        detail: m.confidence >= MIN_CONFIDENCE ? undefined : m.confidence.toFixed(2),
      });
      const valid = tests.every((t) => t.passed);
      if (valid && !firstSample) firstSample = m.sampleInput;
      await this.db.many(`update endpoints set draft_mapping = $2 where id = $1`, [
        m.ep.id,
        JSON.stringify({
          operation: op.slug,
          operationVersion: op.version,
          mapping: m.mapping,
          fixture,
          provenance: {
            kind: 'ai',
            model: ai.model,
            promptVersion: `${DESIGN_PROMPT_VERSION}+${PROMPT_VERSION}`,
            sampleHash: sampleHash(m.example),
            sampleSource: m.ep.doc?.exampleSource === 'live_call' ? 'live_call' : 'docs',
            attempts: m.attempts,
          },
        }),
      ]);
      sources.push({ ...base, status: valid ? 'valid' : 'invalid', tests });
    }
    return { sources, firstSample };
  }

  /**
   * Draft one endpoint's mapping for a function, retrying (up to MAX_ATTEMPTS,
   * with a little more variation each time) while the AI call fails or the
   * mapping doesn't pass its checks against the documented example.
   */
  private async mapEndpoint(ai: OpenAiConfig, ep: any, provisionalOp: ReturnType<typeof hydrateCustomOperation>): Promise<MapResult> {
    const example = ep.doc?.responseExample;
    if (example === undefined) return { ep, status: 'needs_sample' as const };
    let best: MappedSource | null = null;
    let lastError = '';
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      try {
        const p = await proposeWithOpenAi(atAttempt(ai, attempt), { method: ep.method, path: ep.path }, ep.sample_request, example, fetch, [
          provisionalOp,
        ]);
        if (!p.operation) {
          // A deliberate "this endpoint doesn't serve the function": don't retry into a forced fit.
          return {
            ep,
            status: 'invalid' as const,
            tests: [{ name: 'AI says this endpoint serves the function', passed: false, detail: p.notes.slice(0, 160) }],
          };
        }
        const mapping = dropUnusableFields(provisionalOp, p.mapping, p.sampleInput, example);
        const candidate: MappedSource = {
          ep,
          status: 'mapped',
          mapping,
          sampleInput: p.sampleInput,
          confidence: p.confidence,
          example,
          pathTemplate: p.pathTemplate,
          attempts: attempt + 1,
        };
        const tests = testMapping(provisionalOp, {
          operation: provisionalOp.slug,
          operationVersion: '1.0',
          mapping,
          fixture: { input: p.sampleInput, response: example },
          provenance: { kind: 'ai' },
        });
        if (tests.every((t) => t.passed) && p.confidence >= MIN_CONFIDENCE) return candidate;
        if (!best || p.confidence > best.confidence) best = candidate;
        lastError = tests.find((t) => !t.passed)?.detail ?? `low confidence (${p.confidence.toFixed(2)})`;
      } catch (error) {
        lastError = (error as Error).message;
      }
    }
    // Out of attempts: keep the best draft (it is re-checked, and reported invalid, by the caller) or report why.
    return (
      best ?? {
        ep,
        status: 'invalid' as const,
        tests: [{ name: `AI mapping (${MAX_ATTEMPTS} attempts)`, passed: false, detail: lastError.slice(0, 200) }],
      }
    );
  }
}

/** Drop optional fields this provider returns in an unusable form (they'll be null for it). */
function dropUnusableFields(
  op: ReturnType<typeof hydrateCustomOperation>,
  start: AiProposal['mapping'],
  sampleInput: Record<string, string>,
  example: unknown,
) {
  let mapping = start;
  for (let attempt = 0; attempt < 4; attempt++) {
    const tests = testMapping(op, {
      operation: op.slug,
      operationVersion: '1.0',
      mapping,
      fixture: { input: sampleInput, response: example },
      provenance: { kind: 'ai' },
    });
    const failure = tests.find((t) => !t.passed)?.detail ?? '';
    // A value that won't convert ("x: expected ...") or a transform that can't produce the type.
    const conv = /^([a-z0-9_.]+)(?:\[\d+\]\.([a-z0-9_]+))?:/.exec(failure);
    const dsl = /cannot produce \w+ for "([a-z0-9_.]+)"/.exec(failure);
    const field: [string, string, string | undefined] | null = conv
      ? [conv[0], conv[1], conv[2]]
      : dsl
        ? dsl[1].includes('.') && op.output.some((o) => o.type === 'list' && dsl[1].startsWith(`${o.path}.`))
          ? [dsl[0], dsl[1].split('.')[0], dsl[1].split('.').slice(1).join('.')]
          : [dsl[0], dsl[1], undefined]
        : null;
    if (!field) break;
    mapping = {
      ...mapping,
      response: {
        fields: mapping.response.fields
          .map((m) => (field[2] && m.to === field[1] ? { ...m, each: (m.each ?? []).filter((e) => e.to !== field[2]) } : m))
          .filter((m) => field[2] || m.to !== field[1]),
      },
    };
  }
  return mapping;
}
