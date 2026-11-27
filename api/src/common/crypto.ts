import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// ---------------------------------------------------------------------------
// Upstream credentials: AES-256-GCM under a development-only key supplied via
// ARK3_DEV_SECRETS_KEY. Stored as "dev1:<iv>:<tag>:<ciphertext>" (base64) so a
// KMS envelope format ("kms1:...") can be added without ambiguity. config.ts
// refuses to boot in production with this mode.
// ---------------------------------------------------------------------------

export function sealSecret(plaintext: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return ['dev1', iv, cipher.getAuthTag(), ciphertext].map((p) => (typeof p === 'string' ? p : p.toString('base64'))).join(':');
}

export function openSecret(sealed: string, key: Buffer): string {
  const [version, iv, tag, ciphertext] = sealed.split(':');
  if (version !== 'dev1' || !iv || !tag || !ciphertext) throw new Error('Unrecognised secret format');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64')), decipher.final()]).toString('utf8');
}

export const secretHint = (secret: string) => (secret.length >= 8 ? secret.slice(-4) : '');

// ---------------------------------------------------------------------------
// Identifiers and keys
// ---------------------------------------------------------------------------

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

export function randomToken(length: number, alphabet = ALPHABET): string {
  // Rejection sampling keeps the distribution uniform.
  const out: string[] = [];
  const limit = 256 - (256 % alphabet.length);
  while (out.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (byte < limit && out.length < length) out.push(alphabet[byte % alphabet.length]);
    }
  }
  return out.join('');
}

export const newPublicUserId = () => `usr_${randomToken(12)}`;
export const newRequestId = () => `req_${randomToken(20)}`;

/** Gateway keys: 40 random base62 chars, ~238 bits. Only the sha256 is stored. */
export function newGatewayKey(): { key: string; prefix: string; hash: string } {
  const key = `ark3_${randomToken(40, ALPHABET + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ')}`;
  return { key, prefix: key.slice(0, 12), hash: sha256(key) };
}

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

// ---------------------------------------------------------------------------
// Passwords: scrypt from the standard library (no native modules, so the
// Lambda build is architecture-independent). "scrypt$N$salt$hash".
// ---------------------------------------------------------------------------

const N = 16384;
function derive(password: string, salt: Buffer, n: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, 64, { N: n, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? reject(e) : resolve(k))),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${N}$${salt.toString('base64')}$${(await derive(password, salt, N)).toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, n, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !n || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'), Number(n));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// ---------------------------------------------------------------------------
// Session tokens: "<payload b64url>.<hmac b64url>", carried in an httpOnly
// SameSite cookie. Never stored in browser-readable storage.
// ---------------------------------------------------------------------------

export interface SessionPayload {
  uid: string;
  wid: string;
  exp: number; // epoch seconds
}

export function signSession(payload: SessionPayload, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}

export function verifySession(token: string | undefined, secret: string, nowSeconds = Date.now() / 1000): SessionPayload | null {
  if (!token) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = createHmac('sha256', secret).update(body).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (typeof payload.exp !== 'number' || payload.exp < nowSeconds) return null;
    return payload;
  } catch {
    return null;
  }
}
