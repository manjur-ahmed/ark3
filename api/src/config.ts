// Central, validated configuration. Read once at boot; anything missing or
// unsafe fails fast rather than on the first request.

export type SecretsMode = 'dev-local' | 'kms';

export interface AppConfig {
  production: boolean;
  databaseUrl: string;
  redisUrl: string;
  sessionSecret: string;
  secretsMode: SecretsMode;
  devSecretsKey?: Buffer;
  /** Origin of the synthetic mock upstream server, e.g. http://localhost:4010. Unset disables the mock marketplace. */
  mockUpstreamUrl?: string;
  /** Real upstream calls (RapidAPI, direct HTTP) are off unless explicitly enabled. */
  liveUpstreams: boolean;
  gatewayPublicUrl: string;
  frontendUrl: string;
  freeMonthlyRequests: number;
  ratePerMinute: number;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set`);
  return value;
}

let cached: AppConfig | undefined;

export function loadConfig(): AppConfig {
  if (cached) return cached;
  const production = process.env.NODE_ENV === 'production';
  const secretsMode = (process.env.ARK3_SECRETS_MODE ?? 'dev-local') as SecretsMode;
  if (secretsMode !== 'dev-local' && secretsMode !== 'kms') {
    throw new Error('ARK3_SECRETS_MODE must be dev-local or kms');
  }
  if (production && secretsMode === 'dev-local') {
    // Spec section 17: development-only encrypted secrets must never be used
    // in production. KMS envelope encryption is required there.
    throw new Error('Refusing to start: ARK3_SECRETS_MODE=dev-local is prohibited in production');
  }
  if (secretsMode === 'kms') {
    throw new Error('ARK3_SECRETS_MODE=kms is not implemented yet (see TODO.md); production deployment is blocked');
  }
  const devSecretsKey = Buffer.from(required('ARK3_DEV_SECRETS_KEY'), 'base64');
  if (devSecretsKey.length !== 32) {
    throw new Error('ARK3_DEV_SECRETS_KEY must be 32 random bytes, base64-encoded');
  }
  const sessionSecret = required('ARK3_SESSION_SECRET');
  if (sessionSecret.length < 32) throw new Error('ARK3_SESSION_SECRET must be at least 32 characters');

  const mockUpstreamUrl = process.env.ARK3_MOCK_UPSTREAM_URL || undefined;
  if (production && mockUpstreamUrl) {
    throw new Error('ARK3_MOCK_UPSTREAM_URL must not be set in production');
  }

  cached = {
    production,
    databaseUrl: required('DATABASE_URL'),
    redisUrl: required('REDIS_URL'),
    sessionSecret,
    secretsMode,
    devSecretsKey,
    mockUpstreamUrl: mockUpstreamUrl ? new URL(mockUpstreamUrl).origin : undefined,
    liveUpstreams: process.env.ARK3_LIVE_UPSTREAMS === 'true',
    gatewayPublicUrl: process.env.ARK3_GATEWAY_PUBLIC_URL ?? 'http://localhost:3001',
    frontendUrl: process.env.ARK3_FRONTEND_URL ?? 'http://localhost:5173',
    freeMonthlyRequests: Number(process.env.ARK3_FREE_MONTHLY_REQUESTS ?? 1000),
    ratePerMinute: Number(process.env.ARK3_RATE_PER_MINUTE ?? 120),
  };
  return cached;
}

/** Test hook. */
export function setConfigForTests(config: Partial<AppConfig>): void {
  cached = { ...(cached ?? ({} as AppConfig)), ...config };
}
