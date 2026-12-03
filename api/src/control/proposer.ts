// Proposes canonical functions for a group from ITS selected sources only.
//
// In this slice proposals come from deterministic sources: internal mapping
// templates (mock upstreams) and customer-supplied mappings from manual
// import. The AI mapper (spec section 10) slots in here later as a third
// source of *draft* mappings; it would go through exactly the same static
// validation and fixture tests below, and never publish on its own.

import { AdapterMapping, applyResponseMapping, validateMapping } from '../adapters/mapping';
import { checkOutput } from '../adapters/validate-output';
import { templateByKey } from '../adapters/templates';
import { Db } from '../db/db';
import { loadCatalog, OperationDefinition, validateInput } from '../operations/registry';

export interface MappingSource {
  operation: string;
  operationVersion: string;
  mapping: AdapterMapping;
  fixture: { input: Record<string, string>; response: unknown };
  provenance: { kind: 'template' | 'customer' | 'ai'; ref?: string; [k: string]: unknown };
}

export function mappingSourceFor(endpoint: { template_key: string | null; draft_mapping: any; id: string }): MappingSource | null {
  const t = templateByKey(endpoint.template_key);
  if (t)
    return {
      operation: t.operation,
      operationVersion: t.operationVersion,
      mapping: t.mapping,
      fixture: t.fixture,
      provenance: { kind: 'template', ref: t.key },
    };
  const d = endpoint.draft_mapping;
  if (d?.operation && d?.mapping && d?.fixture) {
    return {
      operation: d.operation,
      operationVersion: d.operationVersion ?? '1.0',
      mapping: d.mapping,
      fixture: d.fixture,
      provenance: d.provenance ?? { kind: 'customer', ref: endpoint.id },
    };
  }
  return null;
}

export interface FixtureTest {
  name: string;
  passed: boolean;
  detail?: string;
}

/** Static DSL validation + fixture test + adversarial checks. All must pass to publish. */
export function testMapping(op: OperationDefinition, source: MappingSource): FixtureTest[] {
  const tests: FixtureTest[] = [];
  const problems = validateMapping(source.mapping, op);
  tests.push({ name: 'mapping DSL valid', passed: problems.length === 0, detail: problems.join('; ') || undefined });
  if (problems.length) return tests;
  const input = validateInput(op, source.fixture.input);
  if (!input.ok) {
    tests.push({ name: 'fixture input valid', passed: false, detail: input.message });
    return tests;
  }
  try {
    const verdict = checkOutput(op, input.value, applyResponseMapping(source.mapping, op, source.fixture.response));
    tests.push({ name: 'fixture satisfies contract', passed: verdict.valid, detail: verdict.valid ? undefined : verdict.detail });
  } catch (error) {
    tests.push({ name: 'fixture satisfies contract', passed: false, detail: (error as Error).message });
  }
  // Adversarial: an empty 200 must never validate.
  try {
    const verdict = checkOutput(op, input.value, applyResponseMapping(source.mapping, op, {}));
    tests.push({ name: 'empty response rejected', passed: !verdict.valid });
  } catch {
    tests.push({ name: 'empty response rejected', passed: true });
  }
  return tests;
}

export async function proposeForGroup(db: Db, workspaceId: string, groupId: string) {
  const sources = await db.many(
    `select gs.id as group_source_id, e.id, e.name, e.template_key, e.draft_mapping, p.supplier, p.failure_domain, c.status as connection_status
       from group_sources gs
       join groups g on g.id = gs.group_id and g.workspace_id = $1
       join endpoints e on e.id = gs.endpoint_id and e.workspace_id = $1 and e.removed_at is null
       join providers p on p.id = e.provider_id
       join connections c on c.id = e.connection_id
      where gs.group_id = $2 and gs.enabled
      -- A stable order: candidates are proposed (and so prioritised) in the order their sources joined the group.
      order by gs.created_at, e.created_at, e.id`,
    [workspaceId, groupId],
  );
  const catalog = await loadCatalog(db, workspaceId);
  const byOp = new Map<string, { op: OperationDefinition; candidates: any[] }>();
  const unmapped: Array<{ groupSourceId: string; endpointName: string; reason: string }> = [];
  for (const s of sources) {
    const source = mappingSourceFor(s);
    const op = source && catalog.get(source.operation, source.operationVersion);
    if (!source || !op) {
      unmapped.push({
        groupSourceId: s.group_source_id,
        endpointName: s.name,
        reason: 'No mapping available yet. Re-import this endpoint with a mapping and fixture; AI-assisted mapping is planned.',
      });
      continue;
    }
    const tests = testMapping(op, source);
    const entry = byOp.get(op.slug) ?? { op, candidates: [] };
    entry.candidates.push({
      groupSourceId: s.group_source_id,
      endpointId: s.id,
      endpointName: s.name,
      provider: s.supplier,
      failureDomain: s.failure_domain,
      connectionStatus: s.connection_status,
      provenance: source.provenance,
      mapping: source.mapping,
      tests,
      sampleInput: source.fixture.input,
      valid: tests.every((t) => t.passed),
    });
    byOp.set(op.slug, entry);
  }
  return {
    proposals: [...byOp.values()].map(({ op, candidates }) => {
      const validDomains = new Set(candidates.filter((c) => c.valid).map((c) => c.failureDomain));
      return {
        operation: op.slug,
        operationVersion: op.version,
        functionSlug: op.functionSlug,
        title: op.title,
        candidates,
        coverage: { validCandidates: candidates.filter((c) => c.valid).length, failureDomains: validDomains.size },
        redundancyWarning: validDomains.size < 2 ? 'Fewer than two independent providers can serve this function.' : null,
      };
    }),
    unmapped,
  };
}
