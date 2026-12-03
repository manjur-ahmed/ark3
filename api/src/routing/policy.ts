/**
 * Every mode ranks APIs by reliability first. 'speed' (the default) and 'cost' are the customer's
 * choice for choosing between equally reliable APIs. 'balanced' and 'reliability' are older modes
 * (speed and cost weighed together); 'priority' is a fixed order used internally and in tests.
 */
export type RoutingMode = 'speed' | 'cost' | 'balanced' | 'reliability' | 'priority';

export interface RoutingPolicy {
  mode: RoutingMode;
  /** Priority mode only: false pins to the first candidate with no fallback. */
  priorityFallback: boolean;
  maxAttempts: number;
  deadlineMs: number;
  attemptTimeoutMs: number;
  latencyTargetMs: number;
  /** Hard per-request cap on estimated upstream spend; unknown-cost candidates are excluded when set. */
  maxCostMicrosPerRequest: number | null;
  /** Hard monthly cap on estimated upstream spend for the group; reserved atomically per attempt. */
  monthlyBudgetMicros: number | null;
  /** Omit the provider name from response metadata (the trace keeps it). */
  hideProvider: boolean;
}

export const DEFAULT_POLICY: RoutingPolicy = {
  mode: 'speed',
  priorityFallback: true,
  maxAttempts: 3,
  deadlineMs: 8000,
  attemptTimeoutMs: 2500,
  latencyTargetMs: 2000,
  maxCostMicrosPerRequest: null,
  monthlyBudgetMicros: null,
  hideProvider: false,
};

const LIMITS = {
  maxAttempts: [1, 5],
  deadlineMs: [500, 30000],
  attemptTimeoutMs: [200, 15000],
  latencyTargetMs: [50, 30000],
} as const;

/** Validates a partial policy from the API. Throws with a readable message. */
export function parsePolicy(input: unknown, base: RoutingPolicy = DEFAULT_POLICY): RoutingPolicy {
  if (input === undefined || input === null) return { ...base };
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('policy must be an object');
  const p = { ...base, ...(input as Partial<RoutingPolicy>) };
  if (!['balanced', 'reliability', 'speed', 'cost', 'priority'].includes(p.mode)) throw new Error('policy.mode is invalid');
  for (const [key, [min, max]] of Object.entries(LIMITS)) {
    const v = (p as any)[key];
    if (!Number.isInteger(v) || v < min || v > max) throw new Error(`policy.${key} must be an integer between ${min} and ${max}`);
  }
  for (const key of ['maxCostMicrosPerRequest', 'monthlyBudgetMicros'] as const) {
    const v = p[key];
    if (v !== null && (!Number.isSafeInteger(v) || v < 0)) throw new Error(`policy.${key} must be null or a nonnegative integer`);
  }
  p.priorityFallback = Boolean(p.priorityFallback);
  p.hideProvider = Boolean(p.hideProvider);
  const known = new Set(Object.keys(DEFAULT_POLICY));
  return Object.fromEntries(Object.entries(p).filter(([k]) => known.has(k))) as unknown as RoutingPolicy;
}

/** Function override (partial) on top of the group policy. */
export function effectivePolicy(groupPolicy: unknown, override: unknown): RoutingPolicy {
  const group = parsePolicy(groupPolicy);
  return override ? parsePolicy(override, group) : group;
}
