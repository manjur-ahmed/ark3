import { UpstreamRequest } from '../adapters/mapping';
import { loadConfig } from '../config';
import { openSecret } from '../common/crypto';
import { connectorFor } from '../connectors/connectors';
import { Db } from '../db/db';
import { HttpResult, sendHttp } from '../net/http';
import { assertPublicHost, checkUrlShape, UnsafeUrlError } from '../net/ssrf';
import { loadCatalog, OperationDefinition, validateInput } from '../operations/registry';
import { CircuitBreaker } from '../routing/circuit';
import { effectivePolicy, RoutingPolicy } from '../routing/policy';
import { circuitScope, RouteCandidate, RouteResult, Router } from '../routing/router';
import { StateStore } from '../state/state-store';

export interface PublishedFunction {
  id: string;
  slug: string;
  groupId: string;
  workspaceId: string;
  operation: OperationDefinition;
  policy: RoutingPolicy;
}

/**
 * Candidates for one function: only approved adapters for sources that are
 * currently members of the function's own group, in the same workspace.
 * Read from Postgres on every request so that removing a source or revoking
 * a connection takes effect for the very next dispatch.
 */
export async function loadCandidates(db: Db, functionId: string, workspaceId: string, includeDrafts = false): Promise<RouteCandidate[]> {
  const rows = await db.many(
    `select fc.id as candidate_id, fc.priority, e.id as endpoint_id, e.method, e.base_url, e.path, e.static_headers,
            e.cost_micros, c.id as connection_id, c.status as connection_status, c.marketplace,
            p.supplier, p.failure_domain, av.id as adapter_version_id, av.mapping
       from function_candidates fc
       join group_functions gf on gf.id = fc.function_id
       join group_sources gs on gs.id = fc.group_source_id and gs.group_id = gf.group_id and gs.enabled
       join endpoints e on e.id = gs.endpoint_id and e.enabled and e.removed_at is null and e.workspace_id = $2
       join connections c on c.id = e.connection_id and c.workspace_id = $2
       join providers p on p.id = e.provider_id and p.workspace_id = $2
       join adapter_versions av on av.id = fc.adapter_version_id and av.workspace_id = $2
        and (av.status = 'approved' or ($3 and av.status = 'draft'))
      where fc.function_id = $1 and (fc.enabled or $3)`,
    [functionId, workspaceId, includeDrafts],
  );
  return rows.map((r) => ({
    candidateId: r.candidate_id,
    endpointId: r.endpoint_id,
    connectionId: r.connection_id,
    connectionStatus: r.connection_status,
    providerName: r.supplier,
    failureDomain: r.failure_domain,
    priority: r.priority,
    costMicros: r.cost_micros === null ? null : Number(r.cost_micros),
    adapterVersionId: r.adapter_version_id,
    mapping: r.mapping,
    endpoint: { method: r.method, baseUrl: r.base_url, path: r.path, staticHeaders: r.static_headers ?? {} },
    dispatchable: connectorFor(r.marketplace)?.canDispatch() ?? false,
  }));
}

export class GatewayCore {
  readonly router: Router;

  constructor(
    readonly db: Db,
    readonly store: StateStore,
  ) {
    this.router = new Router({
      store,
      send: (c, req, timeoutMs) => this.send(c, req, timeoutMs),
      onCredentialRejected: (connectionId) => this.markConnectionInvalid(connectionId),
    });
  }

  private send(c: RouteCandidate, req: UpstreamRequest, timeoutMs: number): Promise<HttpResult> {
    return this.sendWithConnection(c.connectionId, req, timeoutMs);
  }

  /**
   * Send one upstream request with a connection's credentials, after the SSRF
   * checks. Used by routing and by the consented onboarding sample call.
   */
  async sendWithConnection(connectionId: string, req: UpstreamRequest, timeoutMs: number): Promise<HttpResult> {
    const config = loadConfig();
    const conn = await this.db.one(`select marketplace, secret_ciphertext, auth_config, status from connections where id = $1`, [connectionId]);
    // Fail closed if the connection vanished or was revoked mid-request.
    if (!conn || conn.status === 'revoked' || conn.status === 'invalid' || !conn.secret_ciphertext) {
      return { status: 401, quotaHeaders: {}, durationMs: 0 };
    }
    const connector = connectorFor(conn.marketplace);
    if (!connector?.canDispatch()) return { status: 0, failure: 'network', quotaHeaders: {}, durationMs: 0 };
    try {
      const origin = checkUrlShape(req.url, { mockOrigin: config.mockUpstreamUrl, allowMock: conn.marketplace === 'mock' });
      if (conn.marketplace === 'mock' && origin !== config.mockUpstreamUrl) throw new UnsafeUrlError('mock endpoint outside mock origin');
      if (conn.marketplace !== 'mock') await assertPublicHost(new URL(req.url).hostname);
    } catch {
      return { status: 0, failure: 'network', quotaHeaders: {}, durationMs: 0 };
    }
    const secret = openSecret(conn.secret_ciphertext, config.devSecretsKey!);
    const auth = connector.buildAuthHeaders(secret, conn.auth_config ?? {}, req);
    return sendHttp({ ...req, headers: { ...req.headers, ...auth } }, timeoutMs);
  }

  private async markConnectionInvalid(connectionId: string) {
    const row = await this.db.one(`update connections set status = 'invalid' where id = $1 and status <> 'revoked' returning workspace_id`, [
      connectionId,
    ]);
    if (row) {
      await this.db.many(`insert into audit_events (workspace_id, action, target, detail) values ($1, 'connection.invalidated', $2, $3)`, [
        row.workspace_id,
        connectionId,
        { reason: 'upstream rejected the credential (401/403)' },
      ]);
    }
  }

  async loadFunction(functionId: string, workspaceId: string, allowDraft = false): Promise<PublishedFunction | undefined> {
    const row = await this.db.one(
      `select gf.id, gf.slug, gf.operation, gf.operation_version, gf.policy_override, g.id as group_id, g.policy
         from group_functions gf join groups g on g.id = gf.group_id
        where gf.id = $1 and g.workspace_id = $2 and g.deleted_at is null and (gf.status = 'published' or $3)`,
      [functionId, workspaceId, allowDraft],
    );
    if (!row) return undefined;
    const operation = (await loadCatalog(this.db, workspaceId)).get(row.operation, row.operation_version);
    if (!operation) return undefined;
    return { id: row.id, slug: row.slug, groupId: row.group_id, workspaceId, operation, policy: effectivePolicy(row.policy, row.policy_override) };
  }

  /** Validate, route and persist one logical request. */
  async execute(fn: PublishedFunction, body: unknown, requestId: string, gatewayKeyId: string | null, includeDrafts = false): Promise<RouteResult> {
    const started = Date.now();
    const input = validateInput(fn.operation, body);
    let result: RouteResult;
    if (!input.ok) {
      // Invalid customer input: stop before any upstream call.
      result = {
        status: 400,
        errorCode: 'invalid_input',
        body: { error: { code: 'invalid_input', message: input.message, request_id: requestId, retryable: false } },
        attempts: [],
        excluded: [],
        recovered: false,
        estimatedCostMicros: 0,
      };
    } else {
      const candidates = await loadCandidates(this.db, fn.id, fn.workspaceId, includeDrafts);
      result = await this.router.route({
        requestId,
        workspaceId: fn.workspaceId,
        groupId: fn.groupId,
        functionId: fn.id,
        op: fn.operation,
        input: input.value,
        candidates,
        policy: fn.policy,
      });
    }
    await this.persist(fn, requestId, gatewayKeyId, result, Date.now() - started);
    return result;
  }

  private async persist(fn: PublishedFunction, requestId: string, keyId: string | null, r: RouteResult, durationMs: number) {
    await this.db.tx(async (client) => {
      const trace = await client.query(
        `insert into request_traces (workspace_id, group_id, function_id, gateway_key_id, request_id, outcome, http_status,
                                     error_code, duration_ms, attempt_count, recovered, served_by_endpoint_id, estimated_cost_micros)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`,
        [
          fn.workspaceId,
          fn.groupId,
          fn.id,
          keyId,
          requestId,
          r.status === 200 ? 'success' : 'error',
          r.status,
          r.errorCode ?? null,
          durationMs,
          r.attempts.length,
          r.recovered,
          r.servedBy?.endpointId ?? null,
          r.estimatedCostMicros,
        ],
      );
      for (const a of r.attempts) {
        await client.query(
          `insert into attempts (trace_id, seq, endpoint_id, adapter_version_id, outcome, classification, http_status, duration_ms, cost_micros, detail)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            trace.rows[0].id,
            a.seq,
            a.candidate.endpointId,
            a.candidate.adapterVersionId,
            a.valid ? 'valid' : 'failed',
            a.classification,
            a.httpStatus,
            a.durationMs,
            a.costMicros,
            a.detail?.slice(0, 300) ?? null,
          ],
        );
      }
    });
  }

  /**
   * Readiness for a published function: untested, healthy single-provider,
   * redundant (2+ distinct failure domains currently usable), degraded, or
   * unavailable. Group health aggregates these, not raw source counts.
   */
  async functionHealth(functionId: string, workspaceId: string) {
    const candidates = await loadCandidates(this.db, functionId, workspaceId);
    const circuit = new CircuitBreaker(this.store);
    const usable: RouteCandidate[] = [];
    const issues: Array<{ endpointId: string; provider: string; reason: string }> = [];
    for (const c of candidates) {
      let reason: string | null = null;
      if (c.connectionStatus === 'invalid' || c.connectionStatus === 'revoked') reason = `connection ${c.connectionStatus}`;
      else if (!c.dispatchable) reason = 'live calls disabled';
      else if ((await circuit.state(circuitScope(c))) === 'open') reason = 'circuit open';
      else if (await this.store.get(`cd:${circuitScope(c)}`)) reason = 'rate-limit cooldown';
      if (reason) issues.push({ endpointId: c.endpointId, provider: c.providerName, reason });
      else usable.push(c);
    }
    const domains = new Set(usable.map((c) => c.failureDomain));
    const allDomains = new Set(candidates.map((c) => c.failureDomain));
    const traffic = await this.db.one(`select count(*)::int as n from request_traces where function_id = $1`, [functionId]);
    let readiness: 'untested' | 'single' | 'redundant' | 'degraded' | 'unavailable';
    if (usable.length === 0) readiness = 'unavailable';
    else if (domains.size < allDomains.size) readiness = 'degraded';
    else if (!traffic?.n) readiness = 'untested';
    else readiness = domains.size >= 2 ? 'redundant' : 'single';
    return {
      readiness,
      usableFailureDomains: domains.size,
      totalFailureDomains: allDomains.size,
      redundancyWarning: domains.size < 2,
      issues,
    };
  }
}
