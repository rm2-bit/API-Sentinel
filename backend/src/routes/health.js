import { Router } from 'express';
import { checkDbHealth } from '../db.js';
import { checkRedisHealth } from '../redis.js';
import { getConnectedClientCount } from '../services/streamService.js';

const router = Router();

router.get('/', async (_req, res) => {
  const result = {
    status: 'ok',
    service: 'api-sentinel',
    uptimeSeconds: Math.round(process.uptime()),
    sseClients: getConnectedClientCount(),
    dependencies: {
      postgres: { ok: false },
      redis: { ok: false },
    },
    timestamp: new Date().toISOString(),
  };

  try {
    result.dependencies.postgres = await checkDbHealth();
  } catch (err) {
    result.dependencies.postgres = { ok: false, error: err.message };
  }

  try {
    result.dependencies.redis = await checkRedisHealth();
  } catch (err) {
    result.dependencies.redis = { ok: false, error: err.message };
  }

  const allOk = result.dependencies.postgres.ok && result.dependencies.redis.ok;
  result.status = allOk ? 'ok' : 'degraded';
  res.status(allOk ? 200 : 503).json(result);
});

export default router;
