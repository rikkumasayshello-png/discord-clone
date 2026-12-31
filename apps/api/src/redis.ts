import Redis from 'ioredis';
import { env } from './env';

/**
 * Redis wrapper with an in-memory fallback so the app also runs with no Redis.
 * When REDIS_URL is set, ioredis is used and the same API is kept.
 */
interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  del(key: string): Promise<void>;
  incr(key: string, ttlSeconds: number): Promise<number>;
  sadd(key: string, member: string): Promise<void>;
  srem(key: string, member: string): Promise<void>;
  smembers(key: string): Promise<string[]>;
  hset(key: string, field: string, value: string): Promise<void>;
  hget(key: string, field: string): Promise<string | null>;
  hgetall(key: string): Promise<Record<string, string>>;
  hdel(key: string, field: string): Promise<void>;
  expire(key: string, ttlSeconds: number): Promise<void>;
  delPattern(pattern: string): Promise<void>;
}

class MemoryKV implements KV {
  private store = new Map<string, { value: unknown; expiresAt: number | null }>();
  private timer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of this.store) {
      if (v.expiresAt && v.expiresAt < now) this.store.delete(k);
    }
  }, 30_000);
  constructor() {
    this.timer.unref?.();
  }
  private live(key: string) {
    const e = this.store.get(key);
    if (!e) return undefined;
    if (e.expiresAt && e.expiresAt < Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return e;
  }
  async get(key: string) {
    const e = this.live(key);
    return e ? (e.value as string) : null;
  }
  async set(key: string, value: string, ttlSeconds?: number) {
    this.store.set(key, { value, expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null });
  }
  async del(key: string) {
    this.store.delete(key);
  }
  async incr(key: string, ttlSeconds: number) {
    const e = this.live(key);
    const next = (e ? Number(e.value) : 0) + 1;
    this.store.set(key, { value: String(next), expiresAt: e?.expiresAt ?? Date.now() + ttlSeconds * 1000 });
    return next;
  }
  async sadd(key: string, member: string) {
    const e = this.live(key);
    const set = new Set<string>(e ? (e.value as Set<string>) : []);
    set.add(member);
    this.store.set(key, { value: set, expiresAt: e?.expiresAt ?? null });
  }
  async srem(key: string, member: string) {
    const e = this.live(key);
    if (!e) return;
    const set = e.value as Set<string>;
    set.delete(member);
  }
  async smembers(key: string) {
    const e = this.live(key);
    return e ? [...(e.value as Set<string>)] : [];
  }
  async hset(key: string, field: string, value: string) {
    const e = this.live(key);
    const map = new Map<string, string>(e ? (e.value as Map<string, string>) : []);
    map.set(field, value);
    this.store.set(key, { value: map, expiresAt: e?.expiresAt ?? null });
  }
  async hget(key: string, field: string) {
    const e = this.live(key);
    return e ? ((e.value as Map<string, string>).get(field) ?? null) : null;
  }
  async hgetall(key: string) {
    const e = this.live(key);
    return e ? Object.fromEntries(e.value as Map<string, string>) : {};
  }
  async hdel(key: string, field: string) {
    const e = this.live(key);
    if (!e) return;
    (e.value as Map<string, string>).delete(field);
  }
  async expire(key: string, ttlSeconds: number) {
    const e = this.live(key);
    if (e) e.expiresAt = Date.now() + ttlSeconds * 1000;
  }
  async delPattern(pattern: string) {
    const prefix = pattern.replace(/\*$/, '');
    for (const k of [...this.store.keys()]) if (k.startsWith(prefix)) this.store.delete(k);
  }
}

class RedisKV implements KV {
  constructor(private client: Redis) {}
  async get(key: string) {
    return this.client.get(key);
  }
  async set(key: string, value: string, ttlSeconds?: number) {
    if (ttlSeconds) await this.client.set(key, value, 'EX', ttlSeconds);
    else await this.client.set(key, value);
  }
  async del(key: string) {
    await this.client.del(key);
  }
  async incr(key: string, ttlSeconds: number) {
    const n = await this.client.incr(key);
    if (n === 1) await this.client.expire(key, ttlSeconds);
    return n;
  }
  async sadd(key: string, member: string) {
    await this.client.sadd(key, member);
  }
  async srem(key: string, member: string) {
    await this.client.srem(key, member);
  }
  async smembers(key: string) {
    return this.client.smembers(key);
  }
  async hset(key: string, field: string, value: string) {
    await this.client.hset(key, field, value);
  }
  async hget(key: string, field: string) {
    return this.client.hget(key, field);
  }
  async hgetall(key: string) {
    return this.client.hgetall(key);
  }
  async hdel(key: string, field: string) {
    await this.client.hdel(key, field);
  }
  async expire(key: string, ttlSeconds: number) {
    await this.client.expire(key, ttlSeconds);
  }
  async delPattern(pattern: string) {
    const keys = await this.client.keys(pattern);
    if (keys.length) await this.client.del(...keys);
  }
}

let redisPub: Redis | null = null;
let redisSub: Redis | null = null;
let kv: KV;

export async function initRedis() {
  if (env.REDIS_URL) {
    try {
      redisPub = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2, lazyConnect: false });
      redisSub = redisPub.duplicate();
      await redisPub.ping();
      kv = new RedisKV(redisPub);
      console.log('[redis] connected', env.REDIS_URL.replace(/\/\/.*@/, '//***@'));
      return true;
    } catch (err) {
      console.warn('[redis] unavailable, using in-memory fallback:', (err as Error).message);
      redisPub = null;
      redisSub = null;
    }
  }
  kv = new MemoryKV();
  console.log('[redis] using in-memory store (set REDIS_URL for Redis)');
  return false;
}

export function getRedis() {
  return redisPub;
}
export function getRedisSub() {
  return redisSub;
}
export function store(): KV {
  if (!kv) kv = new MemoryKV();
  return kv;
}

export function redisEnabled() {
  return Boolean(redisPub);
}
