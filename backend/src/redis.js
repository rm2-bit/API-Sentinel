import Redis from 'ioredis';
import { config } from './config.js';
import { logger } from './logger.js';

export const EVENTS_CHANNEL = 'sentinel:events';

const baseOptions = {
  maxRetriesPerRequest: 2,
  retryStrategy: (times) => Math.min(times * 250, 3000),
  lazyConnect: true,
};

export const redis = new Redis(config.redisUrl, baseOptions);
export const redisSub = new Redis(config.redisUrl, baseOptions);

redis.on('error', (err) => logger.warn('Redis client error', { error: err.message }));
redisSub.on('error', (err) => logger.warn('Redis subscriber error', { error: err.message }));

export async function connectRedis() {
  await Promise.all([redis.connect(), redisSub.connect()]);
  logger.info('Redis connected');
}

export async function checkRedisHealth() {
  const start = Date.now();
  const pong = await redis.ping();
  return { ok: pong === 'PONG', latencyMs: Date.now() - start };
}

export async function cacheGet(key) {
  try {
    const raw = await redis.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function cacheSet(key, value, ttlSeconds = 15) {
  try {
    await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  } catch {
    // Non-fatal cache write failure
  }
}

export async function cacheInvalidatePrefix(prefix) {
  try {
    let cursor = '0';
    do {
      const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100);
      cursor = nextCursor;
      if (keys.length > 0) {
        await redis.del(...keys);
      }
    } while (cursor !== '0');
  } catch {
    // Non-fatal cache invalidation failure
  }
}

export async function acquireLock(lockKey, token, ttlSeconds) {
  try {
    const res = await redis.set(lockKey, token, 'EX', ttlSeconds, 'NX');
    return res === 'OK';
  } catch {
    // Fail closed to avoid duplicate probing if Redis hiccups
    return false;
  }
}

export async function releaseLock(lockKey, token) {
  const script = `
    if redis.call("get", KEYS[1]) == ARGV[1] then
      return redis.call("del", KEYS[1])
    else
      return 0
    end
  `;
  try {
    await redis.eval(script, 1, lockKey, token);
  } catch {
    // Lock will expire naturally via TTL
  }
}

export async function checkAndSetCooldown(key, cooldownSeconds) {
  try {
    const res = await redis.set(key, '1', 'EX', cooldownSeconds, 'NX');
    return res === 'OK';
  } catch {
    return true;
  }
}

export async function publishEvent(event) {
  try {
    await redis.publish(EVENTS_CHANNEL, JSON.stringify(event));
  } catch (err) {
    logger.warn('Failed to publish event to Redis', { error: err.message });
  }
}

export async function closeRedis() {
  await Promise.allSettled([redis.quit(), redisSub.quit()]);
}
