import { randomBytes } from 'node:crypto';
import { hashPassword, newGatewayKey, openSecret, sealSecret, sha256, signSession, verifyPassword, verifySession } from './crypto';
import { parsePolicy } from '../routing/policy';
import { validateInput, getOperation } from '../operations/registry';

describe('crypto', () => {
  const key = randomBytes(32);

  it('round-trips sealed secrets and never stores plaintext', () => {
    const sealed = sealSecret('super-secret-key-1234', key);
    expect(sealed).not.toContain('super-secret');
    expect(openSecret(sealed, key)).toBe('super-secret-key-1234');
    expect(() => openSecret(sealed, randomBytes(32))).toThrow();
  });

  it('gateway keys are high entropy and stored only as a hash', () => {
    const k = newGatewayKey();
    expect(k.key).toMatch(/^ark3_[A-Za-z0-9]{40}$/);
    expect(k.hash).toBe(sha256(k.key));
    expect(k.prefix).toBe(k.key.slice(0, 12));
  });

  it('passwords verify and reject', async () => {
    const h = await hashPassword('correct horse battery');
    expect(await verifyPassword('correct horse battery', h)).toBe(true);
    expect(await verifyPassword('wrong', h)).toBe(false);
  });

  it('sessions reject tampering and expiry', () => {
    const secret = 'x'.repeat(32);
    const token = signSession({ uid: 'u', wid: 'w', exp: 2000 }, secret);
    expect(verifySession(token, secret, 1000)).toEqual({ uid: 'u', wid: 'w', exp: 2000 });
    expect(verifySession(token, secret, 3000)).toBeNull();
    expect(
      verifySession(
        token.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')),
        secret,
        1000,
      ),
    ).toBeNull();
    expect(verifySession(token, 'y'.repeat(32), 1000)).toBeNull();
  });
});

describe('policy and input validation', () => {
  it('rejects out-of-range policy values', () => {
    expect(() => parsePolicy({ maxAttempts: 50 })).toThrow();
    expect(() => parsePolicy({ mode: 'yolo' })).toThrow();
    expect(parsePolicy({ mode: 'speed' }).mode).toBe('speed');
  });

  it('requires exactly one supported identifier', () => {
    const op = getOperation('instagram.get_post', '1.0')!;
    expect(validateInput(op, { shortcode: 'abc12345' }).ok).toBe(true);
    expect(validateInput(op, {}).ok).toBe(false);
    expect(validateInput(op, { shortcode: 'abc12345', url: 'x' }).ok).toBe(false);
    expect(validateInput(op, { shortcode: 'a b' }).ok).toBe(false);
  });
});
