import { getOperation } from '../operations/registry';
import { MemoryStateStore } from '../state/state-store';
import { MetricsStore } from './metrics';
import { DEFAULT_POLICY, RoutingPolicy } from './policy';
import { RouteCandidate, Router } from './router';

// Ranking: reliability first, always; the customer's speed or cost choice only decides between
// APIs that are equally reliable (within the same 5% band).

const op = getOperation('instagram.get_post', '1.0')!;
const WS = 'ws1';

function candidate(id: string, costMicros: number | null, priority: number): RouteCandidate {
  return { candidateId: id, endpointId: id, costMicros, priority } as RouteCandidate;
}

async function setup(samples: Record<string, { valid: number; total: number; latencyMs: number }>) {
  const store = new MemoryStateStore();
  const metrics = new MetricsStore(store);
  for (const [id, s] of Object.entries(samples)) {
    for (let i = 0; i < s.total; i++) await metrics.record(WS, id, op.slug, { valid: i < s.valid, quality: 1, latencyMs: s.latencyMs });
  }
  const router = new Router({ store, send: () => Promise.reject(new Error('not used')), onCredentialRejected: () => Promise.resolve() });
  return (policy: Partial<RoutingPolicy>, candidates: RouteCandidate[]) =>
    router
      .rank(
        { requestId: 'r', workspaceId: WS, groupId: 'g', functionId: 'f', op, input: {}, candidates, policy: { ...DEFAULT_POLICY, ...policy } },
        candidates,
      )
      .then((r) => r.map((c) => c.candidateId));
}

describe('reliability-first ranking', () => {
  it('defaults to speed', () => {
    expect(DEFAULT_POLICY.mode).toBe('speed');
  });

  it('puts the reliable API first even when an unreliable one is faster and cheaper', async () => {
    // "flaky" often returns invalid (malformed/empty) responses but is fast and cheap.
    const rank = await setup({ solid: { valid: 30, total: 30, latencyMs: 900 }, flaky: { valid: 15, total: 30, latencyMs: 100 } });
    const both = [candidate('flaky', 100, 100), candidate('solid', 5000, 110)];
    expect(await rank({ mode: 'speed' }, both)).toEqual(['solid', 'flaky']);
    expect(await rank({ mode: 'cost' }, both)).toEqual(['solid', 'flaky']);
  });

  it('lets speed or cost decide between equally reliable APIs', async () => {
    const rank = await setup({ fast: { valid: 30, total: 30, latencyMs: 150 }, cheap: { valid: 30, total: 30, latencyMs: 900 } });
    const both = [candidate('fast', 5000, 100), candidate('cheap', 100, 110)];
    expect(await rank({ mode: 'speed' }, both)).toEqual(['fast', 'cheap']);
    expect(await rank({ mode: 'cost' }, both)).toEqual(['cheap', 'fast']);
  });

  it('puts APIs with an unknown cost after known ones when choosing by cost', async () => {
    const rank = await setup({ known: { valid: 30, total: 30, latencyMs: 500 }, unknown: { valid: 30, total: 30, latencyMs: 500 } });
    expect(await rank({ mode: 'cost' }, [candidate('unknown', null, 100), candidate('known', 9000, 110)])).toEqual(['known', 'unknown']);
  });
});
