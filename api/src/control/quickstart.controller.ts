import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { sealSecret, secretHint } from '../common/crypto';
import { ApiError } from '../common/http-error';
import { loadConfig } from '../config';
import { Db } from '../db/db';
import { getOperation, hydrateCustomOperation, latestOperation, validateCustomOperation, validateInput } from '../operations/registry';
import type { CustomOperationRow } from '../operations/registry';
import { designFunctions, DESIGN_PROMPT_VERSION, DesignEndpoint } from './ai-designer';
import { MIN_CONFIDENCE, openAiConfig, PROMPT_VERSION, proposeWithOpenAi, sampleHash } from './ai-mapper';
import { DEFAULT_POLICY } from '../routing/policy';
import { FunctionsController } from './functions.controller';
import { slugify } from './groups.controller';
import { testMapping } from './proposer';
import { fetchListing, ListingError, parseLink, sampleRequestFor } from './rapidapi-listing';
import type { ParsedLink } from './rapidapi-listing';
import { audit, CurrentSession, parse, SessionGuard } from './session';
import type { Session } from './session';

const ImportBody = z.object({
  rapidApiKey: z.string().trim().min(8).max(200).optional(),
  /** Optional: a key can be saved on its own (Connect Platform step). */
  urls: z.array(z.string().trim().max(400)).max(10).default([]),
});

const DesignBody = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  /** Design into this existing group instead of creating one. */
  groupId: z.string().uuid().optional(),
  /** Defaults to every API imported from a listing link. */
  urls: z.array(z.string().trim().max(400)).min(1).max(10).optional(),
});

/**
 * "Paste your links" onboarding: import the customer's RapidAPI APIs from
 * their listing links, then let AI design one group of functions across them.
 */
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
export class QuickstartController {
  constructor(
    private readonly db: Db,
    private readonly functions: FunctionsController,
  ) {}

  /**
   * Start building a group's functions in the background (onboarding: the
   * customer adds the code snippet meanwhile). Poll GET /control/groups/:id
   * for build_status. In-process for now; production needs a job queue.
   */
  @Post('build')
  @HttpCode(202)
  async build(@CurrentSession() s: Session, @Body() body: unknown) {
    const input = parse(DesignBody.extend({ groupId: z.string().uuid() }), body);
    const group = await this.db.one(
      `update groups set build_status = 'building', build_error = null, build_started_at = now(), build_finished_at = null
        where id = $1 and workspace_id = $2 and deleted_at is null and (build_status is distinct from 'building' or build_started_at < now() - interval '10 minutes')
        returning id`,
      [input.groupId, s.workspaceId],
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

  private async runBuild(s: Session, input: { groupId: string; urls?: string[] }) {
    try {
      const result = await this.design(s, input);
      let saved = 0;
      for (const f of result.functions) {
        const sources = ((f.sources as Array<{ groupSourceId: string; status: string }>) ?? []).filter((x) => x.status === 'valid');
        if (!f.operation || !sources.length) continue;
        await this.functions.createDraft(s, input.groupId, {
          operation: f.operation,
          groupSourceIds: sources.map((x) => x.groupSourceId),
          exampleInput: f.exampleInput,
        });
        saved++;
      }
      if (!saved) throw new Error('None of your APIs could be mapped to a function yet.');
      await this.db.many(`update groups set build_status = 'ready', build_finished_at = now() where id = $1`, [input.groupId]);
    } catch (error) {
      const message = error instanceof ApiError ? String((error.getResponse() as any)?.error?.message ?? error.message) : (error as Error).message;
      await this.db.many(`update groups set build_status = 'failed', build_error = $2, build_finished_at = now() where id = $1`, [
        input.groupId,
        message.slice(0, 500),
      ]);
    }
  }

  @Post('import')
  @HttpCode(200)
  async import(@CurrentSession() s: Session, @Body() body: unknown) {
    const input = parse(ImportBody, body);
    let conn = await this.db.one(
      `select id from connections where workspace_id = $1 and marketplace = 'rapidapi' and status <> 'revoked' order by created_at limit 1`,
      [s.workspaceId],
    );
    const key = loadConfig().devSecretsKey!;
    if (input.rapidApiKey) {
      if (conn) {
        await this.db.many(`update connections set secret_ciphertext = $2, secret_hint = $3, status = 'unverified' where id = $1`, [
          conn.id,
          sealSecret(input.rapidApiKey, key),
          secretHint(input.rapidApiKey),
        ]);
      } else {
        conn = await this.db.one(
          `insert into connections (workspace_id, marketplace, label, secret_ciphertext, secret_hint, status) values ($1,'rapidapi','RapidAPI',$2,$3,'unverified') returning id`,
          [s.workspaceId, sealSecret(input.rapidApiKey, key), secretHint(input.rapidApiKey)],
        );
      }
      await audit(this.db, s, 'connection.created', conn.id, { marketplace: 'rapidapi', via: 'quickstart' });
    }
    if (!conn) throw new ApiError(400, 'key_required', 'Add your RapidAPI key first');

    const apis: Array<{ url: string; title: string; host: string; endpoints: number; withExamples: number }> = [];
    const errors: Array<{ url: string; message: string }> = [];
    for (const url of [...new Set(input.urls)]) {
      try {
        const link = parseLink(url);
        if (link.kind === 'host') {
          apis.push(await this.importRequestUrl(s, conn.id, link));
          continue;
        }
        const listing = await fetchListing(link.url);
        const provider = await this.db.one(
          `insert into providers (workspace_id, supplier, failure_domain) values ($1,$2,$2)
           on conflict (workspace_id, supplier) do update set supplier = excluded.supplier returning id`,
          [s.workspaceId, listing.owner],
        );
        for (const e of listing.endpoints) {
          const exists = await this.db.one(
            `select id from endpoints where connection_id = $1 and base_url = $2 and path = $3 and method = $4 and removed_at is null`,
            [conn.id, `https://${listing.host}`, e.route, e.method],
          );
          const doc = { summary: e.name, description: e.description, params: e.params, responseExample: e.responseExample };
          if (exists) {
            await this.db.many(`update endpoints set doc = $2, sample_request = $3, listing_url = coalesce(listing_url, $4) where id = $1`, [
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
              conn.id,
              provider.id,
              `${listing.title} · ${e.name}`.slice(0, 120),
              e.method,
              `https://${listing.host}`,
              e.route,
              { 'X-RapidAPI-Host': listing.host },
              sampleRequestFor(e),
              doc,
              listing.url,
            ],
          );
        }
        // Report the link this API is stored under (the first form it was imported with).
        const stored = await this.db.one(
          `select listing_url from endpoints where connection_id = $1 and base_url = $2 and listing_url is not null and removed_at is null limit 1`,
          [conn.id, `https://${listing.host}`],
        );
        apis.push({
          url: stored?.listing_url ?? listing.url,
          title: listing.title,
          host: listing.host,
          endpoints: listing.endpoints.length,
          withExamples: listing.endpoints.filter((e) => e.responseExample !== undefined).length,
        });
      } catch (error) {
        errors.push({ url, message: error instanceof ListingError ? error.message : 'Couldn’t import this API' });
      }
    }
    await audit(this.db, s, 'quickstart.imported', conn.id, { apis: apis.length, errors: errors.length });
    return { apis, errors };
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
    return { url: link.url, title: label, host: link.host, endpoints: 1, withExamples: 0 };
  }

  @Post('design')
  @HttpCode(200)
  async design(@CurrentSession() s: Session, @Body() body: unknown) {
    const input = parse(DesignBody, body);
    const ai = openAiConfig();
    if (!ai) throw new ApiError(422, 'ai_not_configured', 'AI isn’t configured on this server (OPENAI_API_KEY is not set).');
    const rows = await this.db.many(
      `select e.id, e.name, e.method, e.path, e.doc, e.listing_url, e.sample_request, p.supplier
         from endpoints e join providers p on p.id = e.provider_id
        where e.workspace_id = $1 and e.removed_at is null and e.listing_url is not null
          and ($2::text[] is null or e.listing_url = any($2))`,
      [s.workspaceId, input.urls ? input.urls.map((u) => u.replace(/\/+$/, '')) : null],
    );
    if (!rows.length) throw new ApiError(422, 'nothing_imported', 'Import your API links first');

    const refs = new Map<string, (typeof rows)[number]>();
    const endpoints: DesignEndpoint[] = rows.map((r, i) => {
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
        pickedByUser: typeof r.listing_url === 'string' && r.listing_url.endsWith('.p.rapidapi.com'),
      };
    });

    let design;
    try {
      design = await designFunctions(ai, endpoints);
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
      const displayName = input.displayName ?? design.groupName;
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

    const functions: Array<Record<string, unknown>> = [];
    for (const f of design.functions) {
      const fnSlug = slugify(f.slug).replace(/-/g, '_');
      // Normalise the AI's draft contract: flat element names, at least one required input.
      const inputs = f.input.map((i) => ({
        name: i.name,
        description: i.description.slice(0, 300),
        example: String(i.example).slice(0, 300),
        required: i.required,
      }));
      if (inputs.length && !inputs.some((i) => i.required)) inputs[0].required = true;
      const provisional: CustomOperationRow = {
        slug: `${design.domain}.${fnSlug}`,
        version: '1.0',
        title: f.title.slice(0, 120),
        function_slug: fnSlug,
        input: inputs,
        // Everything optional while mapping; required-ness is decided from what the APIs actually return.
        output: f.output.map((o) => ({
          path: o.path,
          type: o.type,
          required: false,
          description: o.description.slice(0, 300),
          ...(o.itemFields
            ? { itemFields: o.itemFields.map((it) => ({ ...it, path: it.path.replace(/\./g, '_').slice(0, 41), required: false })) }
            : {}),
        })),
      };
      if (getOperation(provisional.slug, provisional.version) || latestOperation(provisional.slug)) continue; // never shadow a built-in
      const problems = validateCustomOperation(provisional);
      if (problems.length) {
        functions.push({ functionSlug: fnSlug, title: f.title, error: `Skipped: ${problems.slice(0, 3).join('; ')}`, sources: [] });
        continue;
      }
      const provisionalOp = hydrateCustomOperation(provisional);

      // Phase 2: map each serving endpoint against its documented example (no upstream calls).
      const eps: any[] = f.endpointRefs.map((r) => refs.get(r)).filter(Boolean);
      const mapped = await mapLimit(eps, 4, async (ep) => {
        const example = ep.doc?.responseExample;
        if (example === undefined) return { ep, status: 'needs_sample' as const };
        try {
          const p = await proposeWithOpenAi(ai, { method: ep.method, path: ep.path }, ep.sample_request, example, fetch, [provisionalOp]);
          if (!p.operation)
            return {
              ep,
              status: 'invalid' as const,
              tests: [{ name: 'AI says this endpoint serves the function', passed: false, detail: p.notes.slice(0, 160) }],
            };
          let mapping = p.mapping;
          // Drop optional fields this provider returns in an unusable form (they'll be null for it).
          for (let attempt = 0; attempt < 4; attempt++) {
            const tests = testMapping(provisionalOp, {
              operation: provisionalOp.slug,
              operationVersion: '1.0',
              mapping,
              fixture: { input: p.sampleInput, response: example },
              provenance: { kind: 'ai' },
            });
            const failure = tests.find((t) => !t.passed)?.detail ?? '';
            // A value that won't convert ("x: expected ...") or a transform that can't produce the type.
            const conv = /^([a-z0-9_.]+)(?:\[\d+\]\.([a-z0-9_]+))?:/.exec(failure);
            const dsl = /cannot produce \w+ for "([a-z0-9_.]+)"/.exec(failure);
            const field: [string, string, string | undefined] | null = conv
              ? [conv[0], conv[1], conv[2]]
              : dsl
                ? dsl[1].includes('.') && provisionalOp.output.some((o) => o.type === 'list' && dsl[1].startsWith(`${o.path}.`))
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
          return {
            ep,
            status: 'mapped' as const,
            mapping,
            sampleInput: p.sampleInput,
            confidence: p.confidence,
            example,
            pathTemplate: p.pathTemplate,
          };
        } catch (error) {
          return { ep, status: 'invalid' as const, tests: [{ name: 'AI mapping', passed: false, detail: (error as Error).message }] };
        }
      });

      // Required = returned by every API that could be mapped (honest contract).
      const ok = mapped.filter((m) => m.status === 'mapped');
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
        functions.push({
          functionSlug: fnSlug,
          title: f.title,
          error: 'Skipped: none of your APIs returned usable fields for this function',
          sources: [],
        });
        continue;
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

      const sources: Array<Record<string, unknown>> = [];
      let firstSample: Record<string, string> | undefined;
      for (const m of mapped) {
        const gs = await this.db.one(
          `insert into group_sources (group_id, endpoint_id) values ($1,$2) on conflict (group_id, endpoint_id) do update set enabled = true returning id`,
          [group.id, m.ep.id],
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
              sampleSource: 'docs',
            },
          }),
        ]);
        sources.push({ ...base, status: valid ? 'valid' : 'invalid', tests });
      }

      const exampleInput = Object.fromEntries(op.input.filter((i) => i.required !== false).map((i) => [i.name, firstSample?.[i.name] ?? i.example]));
      functions.push({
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
      });
    }
    await audit(this.db, s, 'quickstart.designed', group.id, { functions: functions.length, model: ai.model });
    return { group: { ...group, base_url: `${loadConfig().gatewayPublicUrl}/${s.publicId}/${group.slug}` }, functions, notes: design.notes };
  }
}
