// The request router: eligibility -> ranking -> sequential attempts with
// semantic validation -> fallback, all inside one overall deadline. It never
// touches credentials (the injected `send` adds auth after mapping) and never
// reaches outside the candidate list it is given, which the gateway builds
// from the group's own approved sources only.

import { AdapterMapping, applyResponseMapping, buildUpstreamRequest, EndpointShape, MappingError } from '../adapters/mapping';
import { checkOutput } from '../adapters/validate-output';
import { HttpResult } from '../net/http';
import { OperationDefinition } from '../operations/registry';
import { StateStore } from '../state/state-store';
import { CircuitBreaker } from './circuit';
import { Metrics, MetricsStore } from './metrics';
import { RoutingPolicy } from './policy';

export interface RouteCandidate {
  candidateId: string;
  endpointId: string;
  connectionId: string;
  connectionStatus: string;
  providerName: string;
  failureDomain: string;
  priority: number;
  costMicros: number | null;
  adapterVersionId: string;
  mapping: AdapterMapping;
  endpoint: EndpointShape;
  /** False when the connector may not dispatch (e.g. live calls disabled). */
  dispatchable: boolean;
}

export type Classification =
  | 'ok'
  | 'timeout'
  | 'network_error'
  | 'redirect_blocked'
  | 'response_too_large'
  | 'rate_limited'
  | 'credential_rejected'
  | 'not_found'
  | 'upstream_5xx'
  | 'upstream_rejected'
  | 'invalid_response'
  | 'empty_response'
  | 'missing_required'
  | 'wrong_identity'
  | 'mapping_error';

export interface AttemptRecord {
  seq: number;
  candidate: RouteCandidate;
  valid: boolean;
  classification: Classification;
  httpStatus: number | null;
  durationMs: number;
  costMicros: number | null;
  detail?: string;
  probe: boolean;
}

export interface Exclusion {
  endpointId: string;
  reason: string;
}

export interface RouteResult {
  status: number;
  body: unknown;
  attempts: AttemptRecord[];
  excluded: Exclusion[];
  servedBy?: RouteCandidate;
  recovered: boolean;
  estimatedCostMicros: number | null;
  errorCode?: string;
}

export interface RouterDeps {
  store: StateStore;
  send(candidate: RouteCandidate, req: ReturnType<typeof buildUpstreamRequest>, timeoutMs: number): Promise<HttpResult>;
  onCredentialRejected(connectionId: string): Promise<void>;
  now?: () => number;
}

export interface RouteArgs {
  requestId: string;
  workspaceId: string;
  groupId: string;
  functionId: string;
  op: OperationDefinition;
  input: Record<string, string>;
  candidates: RouteCandidate[];
  policy: RoutingPolicy;
  /** A sample test: it still updates health (circuit, metrics) but never changes which provider is preferred. */
  sample?: boolean;
}

// Failures that say something about the provider's health for everyone.
const HEALTH_FAILURES = new Set<Classification>([
  'timeout',
  'network_error',
  'redirect_blocked',
  'response_too_large',
  'upstream_5xx',
  'upstream_rejected',
  'invalid_response',
  'empty_response',
  'missing_required',
  'wrong_identity',
]);

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export const circuitScope = (c: Pick<RouteCandidate, 'endpointId' | 'connectionId'>) => `${c.endpointId}:${c.connectionId}`;
const cooldownKey = (c: RouteCandidate) => `cd:${circuitScope(c)}`;
const budgetKey = (groupId: string, now: number) => `budget:${groupId}:${new Date(now).toISOString().slice(0, 7)}`;

/**
 * How well an API delivers what the customer needs: how often it returns a valid response, and how
 * complete those responses are (malformed or empty responses count against both). It always ranks first.
 */
export function reliability(m: Metrics): number {
  return 0.7 * m.validRate + 0.3 * m.quality;
}

/** APIs whose reliability falls in the same 5% band count as equally reliable; the customer's speed or cost choice decides between them. */
const RELIABILITY_BAND = 0.05;
export const reliabilityBand = (m: Metrics) => Math.round(reliability(m) / RELIABILITY_BAND);

/** Among equally reliable APIs: < 0 when `a` should be tried before `b`. */
function preferWithinBand(
  policy: RoutingPolicy,
  a: { m: Metrics; cost: number | null },
  b: { m: Metrics; cost: number | null },
  maxCost: number,
): number {
  if (policy.mode === 'cost') {
    // Unknown cost goes after any known cost.
    if (a.cost === null || b.cost === null) return a.cost === b.cost ? a.m.latencyMs - b.m.latencyMs : a.cost === null ? 1 : -1;
    return a.cost - b.cost || a.m.latencyMs - b.m.latencyMs;
  }
  if (policy.mode === 'speed') return a.m.latencyMs - b.m.latencyMs;
  // Older groups ('balanced', 'reliability'): weigh speed and cost together.
  const value = (x: { m: Metrics; cost: number | null }) =>
    0.6 * clamp01(1 - x.m.latencyMs / policy.latencyTargetMs) + 0.4 * (x.cost === null || maxCost <= 0 ? 0.5 : clamp01(1 - x.cost / maxCost));
  return value(b) - value(a);
}

export class Router {
  private readonly now: () => number;
  private readonly circuit: CircuitBreaker;
  private readonly metrics: MetricsStore;

  constructor(private readonly deps: RouterDeps) {
    this.now = deps.now ?? Date.now;
    this.circuit = new CircuitBreaker(deps.store, this.now);
    this.metrics = new MetricsStore(deps.store);
  }

  async rank(args: RouteArgs, eligible: RouteCandidate[]): Promise<RouteCandidate[]> {
    const { policy } = args;
    if (policy.mode === 'priority') {
      const sorted = [...eligible].sort((a, b) => a.priority - b.priority);
      return policy.priorityFallback ? sorted : sorted.slice(0, 1);
    }
    const known = eligible.map((c) => c.costMicros).filter((c): c is number => c !== null);
    const maxCost = policy.maxCostMicrosPerRequest ?? (known.length ? Math.max(...known) * 1.25 : 0);
    const scored = await Promise.all(
      eligible.map(async (c) => {
        const m = await this.metrics.read(args.workspaceId, c.endpointId, args.op.slug, policy.latencyTargetMs);
        return { c, m, cost: c.costMicros, band: reliabilityBand(m) };
      }),
    );
    // Reliability first, always; then the customer's choice of speed or cost; then the configured order.
    scored.sort((a, b) => b.band - a.band || preferWithinBand(policy, a, b, maxCost) || a.c.priority - b.c.priority);
    // Hysteresis: keep the incumbent while it's still among the most reliable, so traffic doesn't flap.
    const incumbent = await this.deps.store.get(`pref:${args.functionId}`);
    const idx = scored.findIndex((x) => x.c.candidateId === incumbent);
    if (idx > 0 && scored[idx].band === scored[0].band) scored.unshift(...scored.splice(idx, 1));
    return scored.map((x) => x.c);
  }

  async route(args: RouteArgs): Promise<RouteResult> {
    const started = this.now();
    const { policy, op } = args;
    const excluded: Exclusion[] = [];
    const attempts: AttemptRecord[] = [];
    const eligible: RouteCandidate[] = [];

    for (const c of args.candidates) {
      if (c.connectionStatus !== 'active' && c.connectionStatus !== 'unverified')
        excluded.push({ endpointId: c.endpointId, reason: `connection_${c.connectionStatus}` });
      else if (!c.dispatchable) excluded.push({ endpointId: c.endpointId, reason: 'live_calls_disabled' });
      else if (await this.deps.store.get(cooldownKey(c))) excluded.push({ endpointId: c.endpointId, reason: 'rate_limit_cooldown' });
      else if ((policy.maxCostMicrosPerRequest !== null || policy.monthlyBudgetMicros !== null) && c.costMicros === null)
        excluded.push({ endpointId: c.endpointId, reason: 'cost_unknown_under_hard_cap' });
      else if (policy.maxCostMicrosPerRequest !== null && c.costMicros! > policy.maxCostMicrosPerRequest)
        excluded.push({ endpointId: c.endpointId, reason: 'over_cost_cap' });
      else eligible.push(c);
    }

    const ranked = await this.rank(args, eligible);
    const rejectedConnections = new Set<string>();
    const notFoundDomains = new Set<string>();
    let deadlineHit = false;
    let spent = 0;
    let costUnknown = false;

    for (const c of ranked) {
      if (attempts.length >= policy.maxAttempts) break;
      const remaining = policy.deadlineMs - (this.now() - started);
      if (remaining < 50) {
        deadlineHit = true;
        break;
      }
      if (rejectedConnections.has(c.connectionId)) {
        excluded.push({ endpointId: c.endpointId, reason: 'connection_rejected_this_request' });
        continue;
      }
      const decision = await this.circuit.check(circuitScope(c));
      if (!decision.allowed) {
        excluded.push({ endpointId: c.endpointId, reason: 'circuit_open' });
        continue;
      }
      // Spend: per-request cap, then an atomic monthly reservation before dispatch.
      if (c.costMicros !== null && policy.maxCostMicrosPerRequest !== null && spent + c.costMicros > policy.maxCostMicrosPerRequest) {
        excluded.push({ endpointId: c.endpointId, reason: 'request_cost_cap_reached' });
        continue;
      }
      if (policy.monthlyBudgetMicros !== null && c.costMicros !== null) {
        const key = budgetKey(args.groupId, this.now());
        const total = await this.deps.store.incrBy(key, c.costMicros, 40 * 24 * 3_600_000);
        if (total > policy.monthlyBudgetMicros) {
          await this.deps.store.incrBy(key, -c.costMicros);
          excluded.push({ endpointId: c.endpointId, reason: 'monthly_budget_exhausted' });
          continue;
        }
      }

      const seq = attempts.length + 1;
      const record = (r: Omit<AttemptRecord, 'seq' | 'candidate' | 'probe' | 'costMicros'>) => {
        // Every dispatched attempt may be charged upstream, so it is counted
        // even when it failed or timed out.
        const a: AttemptRecord = { ...r, seq, candidate: c, probe: decision.probe, costMicros: c.costMicros };
        attempts.push(a);
        if (c.costMicros === null) costUnknown = true;
        else spent += c.costMicros;
        return a;
      };

      let req: ReturnType<typeof buildUpstreamRequest>;
      try {
        req = buildUpstreamRequest(c.mapping, c.endpoint, args.input);
      } catch (error) {
        excluded.push({ endpointId: c.endpointId, reason: `mapping_error: ${(error as Error).message}` });
        continue;
      }

      const timeoutMs = Math.min(policy.attemptTimeoutMs, remaining);
      const res = await this.deps.send(c, req, timeoutMs);
      const outcome = this.classify(res, op, args.input, c);
      const attempt = record({
        valid: outcome.classification === 'ok',
        classification: outcome.classification,
        httpStatus: res.status || null,
        durationMs: res.durationMs,
        detail: outcome.detail,
      });

      if (outcome.classification === 'rate_limited') {
        await this.deps.store.set(cooldownKey(c), '1', res.retryAfterMs ?? 30_000);
      } else if (outcome.classification === 'credential_rejected') {
        rejectedConnections.add(c.connectionId);
        await this.deps.onCredentialRejected(c.connectionId);
      } else if (outcome.classification === 'not_found') {
        notFoundDomains.add(c.failureDomain);
      }

      if (attempt.valid) {
        await this.circuit.recordSuccess(circuitScope(c));
        await this.metrics.record(args.workspaceId, c.endpointId, op.slug, { valid: true, quality: outcome.quality!, latencyMs: res.durationMs });
        if (!args.sample) await this.deps.store.set(`pref:${args.functionId}`, c.candidateId, 3_600_000);
        return {
          status: 200,
          body: {
            data: outcome.data,
            meta: {
              request_id: args.requestId,
              schema_version: op.version,
              ...(policy.hideProvider ? {} : { provider: c.providerName }),
              attempts: attempts.length,
              cached: false,
            },
          },
          attempts,
          excluded,
          servedBy: c,
          recovered: attempts.length > 1,
          estimatedCostMicros: costUnknown ? null : spent,
        };
      }
      if (HEALTH_FAILURES.has(outcome.classification)) {
        await this.circuit.recordFailure(circuitScope(c), decision.probe);
        await this.metrics.record(args.workspaceId, c.endpointId, op.slug, { valid: false, quality: 0, latencyMs: res.durationMs });
      } else if (decision.probe) {
        // A probe that hit a quota/credential problem proves nothing; free the lease.
        await this.deps.store.del(`cb:probe:${circuitScope(c)}`);
      }
      if (outcome.classification === 'timeout' && this.now() - started >= policy.deadlineMs - 50) {
        deadlineHit = true;
        break;
      }
    }

    const cost = costUnknown ? null : spent;
    const error = (status: number, code: string, message: string, retryable: boolean): RouteResult => ({
      status,
      errorCode: code,
      body: { error: { code, message, request_id: args.requestId, retryable } },
      attempts,
      excluded,
      recovered: false,
      estimatedCostMicros: cost,
    });

    if (attempts.length === 0) {
      if (deadlineHit) return error(504, 'deadline_exceeded', 'The request deadline expired before any provider could be tried', true);
      return error(503, 'no_eligible_provider', 'No eligible, healthy provider is available for this function', true);
    }
    // Absence is only authoritative when independent providers agree.
    if (attempts.every((a) => a.classification === 'not_found') && notFoundDomains.size >= 2) {
      return error(404, 'not_found', 'The requested item was not found by independent providers', false);
    }
    if (deadlineHit) return error(504, 'deadline_exceeded', 'The overall request deadline expired', true);
    return error(502, 'upstream_failed', 'No provider returned a valid response', true);
  }

  private classify(
    res: HttpResult,
    op: OperationDefinition,
    input: Record<string, string>,
    c: RouteCandidate,
  ): { classification: Classification; detail?: string; data?: Record<string, unknown>; quality?: number } {
    if (res.failure === 'timeout') return { classification: 'timeout' };
    if (res.failure === 'network') return { classification: 'network_error' };
    if (res.failure === 'redirect') return { classification: 'redirect_blocked', detail: `HTTP ${res.status}` };
    if (res.failure === 'too_large') return { classification: 'response_too_large' };
    if (res.status === 429) return { classification: 'rate_limited' };
    if (res.status === 401 || res.status === 403) return { classification: 'credential_rejected' };
    if (res.status === 404) return { classification: 'not_found' };
    if (res.status >= 500) return { classification: 'upstream_5xx', detail: `HTTP ${res.status}` };
    if (res.status < 200 || res.status >= 300) return { classification: 'upstream_rejected', detail: `HTTP ${res.status}` };
    if (res.failure === 'not_json' || res.json === undefined) return { classification: 'invalid_response', detail: 'body is not JSON' };
    let data: Record<string, unknown>;
    try {
      data = applyResponseMapping(c.mapping, op, res.json);
    } catch (error) {
      if (error instanceof MappingError) return { classification: 'invalid_response', detail: error.message };
      throw error;
    }
    const verdict = checkOutput(op, input, data);
    if (!verdict.valid) return { classification: verdict.reason, detail: verdict.detail };
    return { classification: 'ok', data, quality: verdict.quality };
  }
}
