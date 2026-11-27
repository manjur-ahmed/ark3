// Short-lived shared state (circuit breakers, rolling metrics, rate limits,
// budget reservations). Redis in every real environment; the in-memory
// implementation exists only for unit tests.

import Redis from 'ioredis';

export interface StateStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlMs?: number): Promise<void>;
  /** SET NX with expiry. True if this caller acquired the key. */
  setIfAbsent(key: string, value: string, ttlMs: number): Promise<boolean>;
  del(key: string): Promise<void>;
  /** Atomic increment; the expiry is applied when the key is created. */
  incrBy(key: string, by: number, ttlMs?: number): Promise<number>;
  /** Push to the head of a list, keep the newest `max`, return the list. */
  pushCapped(key: string, value: string, max: number, ttlMs?: number): Promise<string[]>;
}

export class RedisStateStore implements StateStore {
  constructor(private readonly redis: Redis) {}

  static connect(url: string): RedisStateStore {
    // Fail fast instead of queueing commands while Redis is down: callers
    // treat an error as "fail closed".
    return new RedisStateStore(new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 2000 }));
  }

  get(key: string) {
    return this.redis.get(key);
  }
  async set(key: string, value: string, ttlMs?: number) {
    if (ttlMs) await this.redis.set(key, value, 'PX', ttlMs);
    else await this.redis.set(key, value);
  }
  async setIfAbsent(key: string, value: string, ttlMs: number) {
    return (await this.redis.set(key, value, 'PX', ttlMs, 'NX')) === 'OK';
  }
  async del(key: string) {
    await this.redis.del(key);
  }
  async incrBy(key: string, by: number, ttlMs?: number) {
    // Lua keeps increment + first-time expiry atomic.
    const script = `local v = redis.call('INCRBY', KEYS[1], ARGV[1])
if tonumber(ARGV[2]) > 0 and redis.call('PTTL', KEYS[1]) < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
return v`;
    return Number(await this.redis.eval(script, 1, key, String(by), String(ttlMs ?? 0)));
  }
  async pushCapped(key: string, value: string, max: number, ttlMs?: number) {
    const multi = this.redis
      .multi()
      .lpush(key, value)
      .ltrim(key, 0, max - 1);
    if (ttlMs) multi.pexpire(key, ttlMs);
    multi.lrange(key, 0, max - 1);
    const results = await multi.exec();
    const last = results?.[results.length - 1];
    if (!last || last[0]) throw last?.[0] ?? new Error('redis multi failed');
    return last[1] as string[];
  }
  async quit() {
    await this.redis.quit();
  }
}

export class MemoryStateStore implements StateStore {
  private data = new Map<string, { value: string | string[]; expires?: number }>();
  constructor(private readonly now: () => number = Date.now) {}

  private live(key: string) {
    const entry = this.data.get(key);
    if (entry?.expires !== undefined && entry.expires <= this.now()) {
      this.data.delete(key);
      return undefined;
    }
    return entry;
  }
  get(key: string) {
    const e = this.live(key);
    return Promise.resolve(typeof e?.value === 'string' ? e.value : null);
  }
  set(key: string, value: string, ttlMs?: number) {
    this.data.set(key, { value, expires: ttlMs ? this.now() + ttlMs : undefined });
    return Promise.resolve();
  }
  setIfAbsent(key: string, value: string, ttlMs: number) {
    if (this.live(key)) return Promise.resolve(false);
    this.data.set(key, { value, expires: this.now() + ttlMs });
    return Promise.resolve(true);
  }
  del(key: string) {
    this.data.delete(key);
    return Promise.resolve();
  }
  incrBy(key: string, by: number, ttlMs?: number) {
    const e = this.live(key);
    const next = Number(e?.value ?? 0) + by;
    this.data.set(key, { value: String(next), expires: e?.expires ?? (ttlMs ? this.now() + ttlMs : undefined) });
    return Promise.resolve(next);
  }
  pushCapped(key: string, value: string, max: number, ttlMs?: number) {
    const e = this.live(key);
    const list = [value, ...((e?.value as string[]) ?? [])].slice(0, max);
    this.data.set(key, { value: list, expires: ttlMs ? this.now() + ttlMs : e?.expires });
    return Promise.resolve(list);
  }
}
