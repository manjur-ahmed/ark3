// Tenant-local rolling metrics per (workspace, endpoint, operation), as
// EWMAs with a cold-start prior blended in until enough samples exist.

import { StateStore } from '../state/state-store';

export interface Metrics {
  n: number;
  validRate: number;
  quality: number;
  latencyMs: number;
}

const ALPHA = 0.2;
const MIN_SAMPLES = 5;

export function prior(latencyTargetMs: number): Metrics {
  return { n: 0, validRate: 0.9, quality: 0.75, latencyMs: latencyTargetMs * 0.5 };
}

export class MetricsStore {
  constructor(private readonly store: StateStore) {}

  private key(workspaceId: string, endpointId: string, operation: string) {
    return `m:${workspaceId}:${endpointId}:${operation}`;
  }

  async read(workspaceId: string, endpointId: string, operation: string, latencyTargetMs: number): Promise<Metrics> {
    const raw = await this.store.get(this.key(workspaceId, endpointId, operation));
    const p = prior(latencyTargetMs);
    if (!raw) return p;
    const m = JSON.parse(raw) as Metrics;
    const w = Math.min(m.n / MIN_SAMPLES, 1);
    return {
      n: m.n,
      validRate: p.validRate * (1 - w) + m.validRate * w,
      quality: p.quality * (1 - w) + m.quality * w,
      latencyMs: p.latencyMs * (1 - w) + m.latencyMs * w,
    };
  }

  async record(workspaceId: string, endpointId: string, operation: string, sample: { valid: boolean; quality: number; latencyMs: number }) {
    const key = this.key(workspaceId, endpointId, operation);
    const raw = await this.store.get(key);
    const prev = raw ? (JSON.parse(raw) as Metrics) : undefined;
    const ewma = (old: number | undefined, value: number) => (old === undefined ? value : old + ALPHA * (value - old));
    const next: Metrics = {
      n: (prev?.n ?? 0) + 1,
      validRate: ewma(prev?.validRate, sample.valid ? 1 : 0),
      quality: ewma(prev?.quality, sample.valid ? sample.quality : 0),
      latencyMs: ewma(prev?.latencyMs, sample.latencyMs),
    };
    await this.store.set(key, JSON.stringify(next), 30 * 24 * 3_600_000);
  }
}
