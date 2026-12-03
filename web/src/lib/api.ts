// Thin client for the control API. The session is an httpOnly cookie, so no
// credential is ever readable from page script or stored in the browser.
// Every state-changing request carries the CSRF header the API requires.

export const DASHBOARD_ENABLED = import.meta.env.VITE_DASHBOARD !== 'off'
const BASE = import.meta.env.VITE_API_URL ?? ''

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    credentials: 'include',
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), 'x-ark3-csrf': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  const json = text ? JSON.parse(text) : null
  if (!res.ok) {
    throw new ApiError(res.status, json?.error?.code ?? 'error', json?.error?.message ?? `Request failed (${res.status})`)
  }
  return json as T
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
}

// ---- Shapes returned by the control API (only what the UI reads) ----

export type Readiness = 'untested' | 'single' | 'redundant' | 'degraded' | 'unavailable' | 'no_functions'

export interface Me {
  user: { email: string; publicId: string }
  workspace: { id: string; name: string; role: string }
  gatewayBaseUrl: string
}

export interface Platform {
  marketplace: string
  label: string
  available: boolean
  availabilityNote: string
  discovery: 'supported' | 'unsupported' | 'unknown'
  discoveryNote: string
  liveDispatch: boolean
}

export interface ImportedEndpoint {
  id: string
  connection_id: string
  name: string
  method: string
  base_url: string
  path: string
  cost_micros: string | null
  currency: string
  has_template: boolean
  has_mapping: boolean
  supplier: string
  failure_domain: string
  group_count: number
}

export interface Connection {
  id: string
  marketplace: string
  label: string
  secret: string
  status: 'unverified' | 'active' | 'invalid' | 'revoked'
  verified_at: string | null
  created_at: string
  platform: Platform
  endpoints: ImportedEndpoint[]
}

export interface GroupSummary {
  id: string
  display_name: string
  slug: string
  base_url: string
  source_count: number
  function_count: number
  health: Readiness
  /** Functions are created in the background after onboarding; null for groups that never had a build. */
  build_status: BuildStatus
}

export type BuildStatus = 'building' | 'ready' | 'failed' | null

export interface Policy {
  mode: 'balanced' | 'reliability' | 'speed' | 'cost' | 'priority'
  priorityFallback: boolean
  maxAttempts: number
  deadlineMs: number
  attemptTimeoutMs: number
  latencyTargetMs: number
  maxCostMicrosPerRequest: number | null
  monthlyBudgetMicros: number | null
  hideProvider: boolean
}

export interface FunctionHealth {
  readiness: Readiness
  usableFailureDomains: number
  totalFailureDomains: number
  redundancyWarning: boolean
  issues: Array<{ endpointId: string; provider: string; reason: string }>
}

export interface GroupDetail {
  group: {
    id: string
    display_name: string
    slug: string
    policy: Policy
    base_url: string
    created_at: string
    build_status?: BuildStatus
    build_error?: string | null
    /** What the last build couldn't use (skipped links, endpoints with no example), in words for the customer. */
    build_notes?: string[]
    sampling_enabled: boolean
    sampling_interval_minutes: number
    /** Sample every function on every API (default: one function per API). */
    sampling_all_functions: boolean
  }
  sources: Array<{
    id: string
    enabled: boolean
    endpoint_id: string
    name: string
    method: string
    path: string
    supplier: string
    failure_domain: string
    marketplace: string
    connection_label: string
    connection_status: string
  }>
  functions: Array<{
    id: string
    slug: string
    title: string
    inputs: string[]
    operation: string
    operation_version: string
    status: string
    config_version: number
    candidate_count: number
    provider_count: number
    /** The APIs behind it, by name. */
    suppliers: string[]
    /** Of this function's APIs: how many passed their latest sample test, out of how many were sampled. */
    samples_passed: number
    samples_run: number
    requests_7d: number
    successes_7d: number
    p50_ms_7d: number | null
    last_request_at: string | null
  }>
  health: { readiness: Readiness; functions: Array<FunctionHealth & { id: string; slug: string }> }
}

export interface Proposal {
  operation: string
  operationVersion: string
  functionSlug: string
  title: string
  candidates: Array<{
    groupSourceId: string
    endpointId: string
    endpointName: string
    provider: string
    failureDomain: string
    provenance: { kind: string; ref: string }
    mapping: unknown
    tests: Array<{ name: string; passed: boolean; detail?: string }>
    valid: boolean
  }>
  coverage: { validCandidates: number; failureDomains: number }
  redundancyWarning: string | null
}

export interface ProposalResult {
  proposals: Proposal[]
  unmapped: Array<{ groupSourceId: string; endpointName: string; reason: string }>
}

export interface TraceRow {
  id: string
  request_id: string
  outcome: 'success' | 'error'
  http_status: number
  error_code: string | null
  duration_ms: number
  attempt_count: number
  recovered: boolean
  created_at: string
  group_name: string | null
  group_slug: string | null
  function_slug: string | null
  served_by: string | null
}

export interface AttemptRow {
  seq: number
  outcome: string
  classification: string
  http_status: number | null
  duration_ms: number
  cost_micros: string | null
  detail: string | null
  endpoint_name: string | null
  supplier: string | null
  failure_domain: string | null
}
