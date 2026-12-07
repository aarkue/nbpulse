// A small key-value interface with hashes and plain keys: Upstash Redis when its
// environment variables are set, otherwise in memory for local development.
import { Redis } from "@upstash/redis";

function memoryStore() {
  const hashes = new Map();
  const keys = new Map();
  const hash = (key) => {
    if (!hashes.has(key)) hashes.set(key, new Map());
    return hashes.get(key);
  };
  return {
    kind: "memory",
    async hset(key, field, value) { hash(key).set(field, value); },
    async hsetnx(key, field, value) { if (!hash(key).has(field)) hash(key).set(field, value); },
    async hdel(key, field) { hash(key).delete(field); },
    async hgetall(key) { return Object.fromEntries(hash(key)); },
    async get(key) { return keys.has(key) ? keys.get(key) : null; },
    async set(key, value) { keys.set(key, value); },
    async del(key) { keys.delete(key); hashes.delete(key); },
  };
}

export function redisStore(redis) {
  // Values are stored as JSON strings, so that both stores return the same shapes.
  const parse = (v) => (typeof v === "string" ? JSON.parse(v) : v);
  return {
    kind: "redis",
    async hset(key, field, value) { await redis.hset(key, { [field]: JSON.stringify(value) }); },
    async hsetnx(key, field, value) { await redis.hsetnx(key, field, JSON.stringify(value)); },
    async hdel(key, field) { await redis.hdel(key, field); },
    async hgetall(key) {
      // Without automatic deserialization, Upstash returns [field, value, field, value, ...].
      const all = (await redis.hgetall(key)) || [];
      const pairs = [];
      if (Array.isArray(all)) for (let i = 0; i + 1 < all.length; i += 2) pairs.push([all[i], all[i + 1]]);
      else pairs.push(...Object.entries(all));
      return Object.fromEntries(pairs.map(([k, v]) => [k, parse(v)]));
    },
    async get(key) { const v = await redis.get(key); return v == null ? null : parse(v); },
    async set(key, value) { await redis.set(key, JSON.stringify(value)); },
    async del(key) { await redis.del(key); },
  };
}

export function createStore(env = process.env) {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  if (url && token) return redisStore(new Redis({ url, token, automaticDeserialization: false }));
  return memoryStore();
}
