import { templateByKey } from '../adapters/templates';
import { HttpResult } from '../net/http';
import { getOperation } from '../operations/registry';
import { MemoryStateStore } from '../state/state-store';
import { CircuitBreaker, CIRCUIT } from './circuit';
import { DEFAULT_POLICY, RoutingPolicy } from './policy';
import { circuitScope, RouteCandidate, Router } from './router';

const op = getOperation('instagram.get_post', '1.0')!;
const A = templateByKey('mock.provider_a.post')!;
const B = templateByKey('mock.provider_b.post')!;

function candidate(id: string, template = A, extra: Partial<RouteCandidate> = {}): RouteCandidate {
  return {
    candidateId: `cand-${id}`,
    endpointId: `ep-${id}`,
    connectionId: `conn-${id}`,
    connectionStatus: 'active',
    providerName: `Provider ${id.toUpperCase()}`,
    failureDomain: `fd-${id}`,
    priority: 100,
    costMicros: 1000,
    adapterVersionId: `av-${id}`,
    mapping: template.mapping,
    endpoint: { method: 'GET', baseUrl: 'https://example.test', path: id === 'b' ? '/posts/{shortcode}' : '/post', staticHeaders: {} },
    dispatchable: true,
    ...extra,
  };
}

const okA = (code: string): HttpResult => ({
  status: 200,
  json: { result: { id: 1, shortcode: code, caption: null, likes: 5, taken_at: 1767225600, owner: { username: 'u' } } },
  quotaHeaders: {},
  durationMs: 10,
});
const okB = (code: string): HttpResult => ({
  status: 200,
  json: { data: { code, text: 'hi', like_count: 7, timestamp: '2026-01-01T00:00:00Z', user: { handle: 'u' } } },
  quotaHeaders: {},
  durationMs: 10,
});

function setup(responses: Record<string, (code: string) => HttpResult | Promise<HttpResult>>, policy: Partial<RoutingPolicy> = {}) {
  let now = 1_000_000;
  const store = new MemoryStateStore(() => now);
  const calls: string[] = [];
  const rejected: string[] = [];
  const router = new Router({
    store,
    now: () => now,
    send: (c, req) => {
      calls.push(c.endpointId);
      const code = new URL(req.url).searchParams.get('code') ?? decodeURIComponent(req.url.split('/').pop()!);
      return Promise.resolve(responses[c.endpointId](code));
    },
    onCredentialRejected: (id) => {
      rejected.push(id);
      return Promise.resolve();
    },
  });
  const run = (candidates: RouteCandidate[], input = { shortcode: 'abc12345' }) =>
    router.route({
      requestId: 'req_test',
      workspaceId: 'ws',
      groupId: 'g',
      functionId: 'f',
      op,
      input,
      candidates,
      policy: { ...DEFAULT_POLICY, mode: 'priority', ...policy },
    });
  return { run, calls, rejected, store, advance: (ms: number) => (now += ms) };
}

describe('Router', () => {
  it('returns a canonical response with nulls for missing optional fields', async () => {
    const t = setup({ 'ep-a': okA });
    const r = await t.run([candidate('a')]);
    expect(r.status).toBe(200);
    const body = r.body as any;
    expect(body.data).toEqual({
      id: '1',
      shortcode: 'abc12345',
      caption: null,
      like_count: 5,
      comment_count: null,
      published_at: '2026-01-01T00:00:00.000Z',
      author: { username: 'u' },
    });
    expect(body.meta).toMatchObject({ request_id: 'req_test', schema_version: '1.0', provider: 'Provider A', attempts: 1, cached: false });
  });

  it('falls back on a malformed HTTP 200', async () => {
    const t = setup({
      'ep-a': (code) => ({ ...okA(code), json: { result: { shortcode: code, likes: 'lots', owner: { username: 'u' } } } }),
      'ep-b': okB,
    });
    const r = await t.run([candidate('a', A, { priority: 1 }), candidate('b', B, { priority: 2 })]);
    expect(r.status).toBe(200);
    expect(r.attempts.map((a) => a.classification)).toEqual(['invalid_response', 'ok']);
    expect(r.recovered).toBe(true);
  });

  it('falls back on wrong identity', async () => {
    const t = setup({ 'ep-a': () => okA('someoneelse'), 'ep-b': okB });
    const r = await t.run([candidate('a', A, { priority: 1 }), candidate('b', B, { priority: 2 })]);
    expect(r.attempts[0].classification).toBe('wrong_identity');
    expect((r.body as any).data.shortcode).toBe('abc12345');
  });

  it('treats an empty 200 as invalid', async () => {
    const t = setup({ 'ep-a': () => ({ status: 200, json: {}, quotaHeaders: {}, durationMs: 5 }) });
    const r = await t.run([candidate('a')]);
    expect(r.status).toBe(502);
    expect(r.attempts[0].classification).toBe('empty_response');
  });

  it('recovers from a timeout on A via B within the deadline', async () => {
    const t = setup({ 'ep-a': () => ({ status: 0, failure: 'timeout', quotaHeaders: {}, durationMs: 2500 }), 'ep-b': okB });
    const r = await t.run([candidate('a', A, { priority: 1 }), candidate('b', B, { priority: 2 })]);
    expect(r.status).toBe(200);
    expect(r.attempts.map((a) => a.classification)).toEqual(['timeout', 'ok']);
  });

  it('returns a stable error body when every provider fails', async () => {
    const fail = (): HttpResult => ({ status: 500, quotaHeaders: {}, durationMs: 5 });
    const t = setup({ 'ep-a': fail, 'ep-b': fail });
    const r = await t.run([candidate('a', A), candidate('b', B)]);
    expect(r.status).toBe(502);
    expect(r.body).toEqual({ error: { code: 'upstream_failed', message: expect.any(String), request_id: 'req_test', retryable: true } });
  });

  it('returns 503 when there is no eligible provider (no backup)', async () => {
    const t = setup({});
    const r = await t.run([candidate('a', A, { connectionStatus: 'revoked' })]);
    expect(r.status).toBe(503);
    expect(t.calls).toHaveLength(0);
    expect(r.excluded[0].reason).toBe('connection_revoked');
  });

  it('caps attempts at maxAttempts and never retries the same provider', async () => {
    const fail = (): HttpResult => ({ status: 503, quotaHeaders: {}, durationMs: 5 });
    const t = setup({ 'ep-a': fail, 'ep-b': fail, 'ep-c': fail, 'ep-d': fail }, { maxAttempts: 3 });
    await t.run(['a', 'b', 'c', 'd'].map((id) => candidate(id, id === 'b' ? B : A)));
    expect(t.calls).toEqual(['ep-a', 'ep-b', 'ep-c']);
  });

  it('skips an open circuit, then allows exactly one half-open probe', async () => {
    const t = setup({ 'ep-a': okA, 'ep-b': okB });
    const a = candidate('a', A, { priority: 1 });
    const b = candidate('b', B, { priority: 2 });
    const breaker = new CircuitBreaker(t.store, () => 1_000_000);
    for (let i = 0; i < CIRCUIT.consecutiveToOpen; i++) await breaker.recordFailure(circuitScope(a), false);
    const r1 = await t.run([a, b]);
    expect(t.calls).toEqual(['ep-b']);
    expect(r1.excluded).toContainEqual({ endpointId: 'ep-a', reason: 'circuit_open' });

    t.advance(CIRCUIT.baseCooldownMs + 1);
    const breakerLater = new CircuitBreaker(t.store, () => 1_000_000 + CIRCUIT.baseCooldownMs + 1);
    // Another caller grabs the probe first: this request must skip A.
    expect(await breakerLater.check(circuitScope(a))).toEqual({ allowed: true, probe: true });
    t.calls.length = 0;
    await t.run([a, b]);
    expect(t.calls).toEqual(['ep-b']);
  });

  it('closes the circuit after a valid half-open probe', async () => {
    const t = setup({ 'ep-a': okA });
    const a = candidate('a');
    const breaker = new CircuitBreaker(t.store, () => 1_000_000);
    for (let i = 0; i < CIRCUIT.consecutiveToOpen; i++) await breaker.recordFailure(circuitScope(a), false);
    t.advance(CIRCUIT.baseCooldownMs + 1);
    const r = await t.run([a]);
    expect(r.status).toBe(200);
    expect(r.attempts[0].probe).toBe(true);
    expect(await new CircuitBreaker(t.store, () => 1_000_000 + CIRCUIT.baseCooldownMs + 2).state(circuitScope(a))).toBe('closed');
  });

  it('respects Retry-After on 429 and switches provider', async () => {
    const t = setup({ 'ep-a': () => ({ status: 429, retryAfterMs: 5000, quotaHeaders: {}, durationMs: 5 }), 'ep-b': okB });
    const a = candidate('a', A, { priority: 1 });
    const b = candidate('b', B, { priority: 2 });
    const r1 = await t.run([a, b]);
    expect(r1.attempts.map((x) => x.classification)).toEqual(['rate_limited', 'ok']);
    t.calls.length = 0;
    await t.run([a, b]);
    expect(t.calls).toEqual(['ep-b']); // A cooling down
    t.advance(5001);
    t.calls.length = 0;
    await t.run([a, b]);
    expect(t.calls[0]).toBe('ep-a');
  });

  it('marks a rejected credential and does not reuse that connection', async () => {
    const t = setup({ 'ep-a': () => ({ status: 401, quotaHeaders: {}, durationMs: 5 }), 'ep-a2': okA, 'ep-b': okB });
    const a = candidate('a', A, { priority: 1 });
    const a2 = candidate('a2', A, { priority: 2, connectionId: 'conn-a' });
    const b = candidate('b', B, { priority: 3 });
    const r = await t.run([a, a2, b]);
    expect(t.rejected).toEqual(['conn-a']);
    expect(t.calls).toEqual(['ep-a', 'ep-b']);
    expect(r.status).toBe(200);
  });

  it('excludes unknown-cost candidates under a hard cost cap', async () => {
    const t = setup({ 'ep-a': okA, 'ep-b': okB }, { maxCostMicrosPerRequest: 5000 });
    const r = await t.run([candidate('a', A, { costMicros: null, priority: 1 }), candidate('b', B, { priority: 2 })]);
    expect(t.calls).toEqual(['ep-b']);
    expect(r.excluded).toContainEqual({ endpointId: 'ep-a', reason: 'cost_unknown_under_hard_cap' });
  });

  it('concurrent requests cannot exceed the monthly budget reservation', async () => {
    const t = setup({ 'ep-a': okA }, { monthlyBudgetMicros: 3000 });
    const a = candidate('a', A, { costMicros: 1000 });
    const results = await Promise.all(Array.from({ length: 10 }, () => t.run([a])));
    expect(results.filter((r) => r.status === 200)).toHaveLength(3);
    expect(t.calls).toHaveLength(3);
  });

  it('only returns 404 when independent providers agree', async () => {
    const nf = (): HttpResult => ({ status: 404, quotaHeaders: {}, durationMs: 5 });
    const one = setup({ 'ep-a': nf });
    expect((await one.run([candidate('a')])).status).toBe(502);
    const two = setup({ 'ep-a': nf, 'ep-b': nf });
    expect((await two.run([candidate('a', A), candidate('b', B)])).status).toBe(404);
    // A reseller of the same supplier is the same failure domain: not corroboration.
    const same = setup({ 'ep-a': nf, 'ep-b': nf });
    expect((await same.run([candidate('a', A), candidate('b', B, { failureDomain: 'fd-a' })])).status).toBe(502);
  });

  it('stops at the overall deadline', async () => {
    const clock: { advance: (ms: number) => unknown } = { advance: () => undefined };
    const slow = (): HttpResult => {
      clock.advance(4000);
      return { status: 0, failure: 'timeout', quotaHeaders: {}, durationMs: 4000 };
    };
    const t = setup({ 'ep-a': slow, 'ep-b': slow, 'ep-c': okA }, { deadlineMs: 8000 });
    clock.advance = t.advance;
    const r = await t.run([candidate('a'), candidate('b', B), candidate('c')]);
    expect(r.status).toBe(504);
    expect(t.calls).toEqual(['ep-a', 'ep-b']);
  });

  it('hides the provider name when configured', async () => {
    const t = setup({ 'ep-a': okA }, { hideProvider: true });
    const r = await t.run([candidate('a')]);
    expect((r.body as any).meta.provider).toBeUndefined();
    expect(r.servedBy?.providerName).toBe('Provider A');
  });

  it('skips candidates whose connector may not dispatch (live calls disabled)', async () => {
    const t = setup({});
    const r = await t.run([candidate('a', A, { dispatchable: false })]);
    expect(r.status).toBe(503);
    expect(t.calls).toHaveLength(0);
  });
});
