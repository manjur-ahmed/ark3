// Circuit breaker per (endpoint, connection). Closed -> open after 5
// consecutive retryable failures, or >50% failures across at least 10 recent
// attempts. After the cooldown exactly one caller wins the half-open probe
// (SET NX). A valid probe closes the circuit; a failed one reopens it with
// doubled cooldown (capped). Credential and quota failures are not counted:
// they say nothing about the provider's health for everyone else.

import { StateStore } from '../state/state-store';

export const CIRCUIT = {
  consecutiveToOpen: 5,
  windowSize: 10,
  windowFailureRatio: 0.5,
  baseCooldownMs: 60_000,
  maxCooldownMs: 600_000,
  probeLeaseMs: 15_000,
};

interface OpenState {
  openedAt: number;
  cooldownMs: number;
}

export type CircuitDecision = { allowed: true; probe: boolean } | { allowed: false; state: 'open' };

export class CircuitBreaker {
  constructor(
    private readonly store: StateStore,
    private readonly now: () => number = Date.now,
  ) {}

  private k(scope: string) {
    return { open: `cb:open:${scope}`, probe: `cb:probe:${scope}`, consec: `cb:consec:${scope}`, window: `cb:win:${scope}` };
  }

  async state(scope: string): Promise<'closed' | 'open' | 'half_open'> {
    const raw = await this.store.get(this.k(scope).open);
    if (!raw) return 'closed';
    const s = JSON.parse(raw) as OpenState;
    return this.now() >= s.openedAt + s.cooldownMs ? 'half_open' : 'open';
  }

  async check(scope: string): Promise<CircuitDecision> {
    const keys = this.k(scope);
    const raw = await this.store.get(keys.open);
    if (!raw) return { allowed: true, probe: false };
    const s = JSON.parse(raw) as OpenState;
    if (this.now() < s.openedAt + s.cooldownMs) return { allowed: false, state: 'open' };
    const won = await this.store.setIfAbsent(keys.probe, '1', CIRCUIT.probeLeaseMs);
    return won ? { allowed: true, probe: true } : { allowed: false, state: 'open' };
  }

  async recordSuccess(scope: string): Promise<void> {
    const keys = this.k(scope);
    await Promise.all([this.store.del(keys.open), this.store.del(keys.probe), this.store.del(keys.consec)]);
    await this.store.pushCapped(keys.window, '1', CIRCUIT.windowSize, 3_600_000);
  }

  async recordFailure(scope: string, probe: boolean): Promise<void> {
    const keys = this.k(scope);
    if (probe) {
      const raw = await this.store.get(keys.open);
      const prev = raw ? (JSON.parse(raw) as OpenState).cooldownMs : CIRCUIT.baseCooldownMs;
      await this.open(scope, Math.min(prev * 2, CIRCUIT.maxCooldownMs));
      await this.store.del(keys.probe);
      return;
    }
    const consecutive = await this.store.incrBy(keys.consec, 1, 3_600_000);
    const window = await this.store.pushCapped(keys.window, '0', CIRCUIT.windowSize, 3_600_000);
    const failures = window.filter((v) => v === '0').length;
    const ratioTrip = window.length >= CIRCUIT.windowSize && failures / window.length > CIRCUIT.windowFailureRatio;
    if (consecutive >= CIRCUIT.consecutiveToOpen || ratioTrip) await this.open(scope, CIRCUIT.baseCooldownMs);
  }

  private async open(scope: string, cooldownMs: number) {
    const keys = this.k(scope);
    const state: OpenState = { openedAt: this.now(), cooldownMs };
    await this.store.set(keys.open, JSON.stringify(state), cooldownMs + 3_600_000);
    await this.store.del(keys.consec);
  }
}
