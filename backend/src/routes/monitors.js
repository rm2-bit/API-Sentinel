import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { cacheInvalidatePrefix, publishEvent } from '../redis.js';
import { validateTargetUrl } from '../services/monitorEngine.js';
import { getHeartbeatsMap, getMonitorMetrics } from '../services/analyticsService.js';

import { runExclusive } from '../services/scheduler.js';

const router = Router();

const uuidSchema = z.string().uuid();

const monitorSchema = z.object({
  name: z.string().trim().min(2).max(120),
  url: z.string().trim().url().max(2048),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']).default('GET'),
  headers: z.record(z.string(), z.string()).optional().default({}),
  body: z.string().max(10000).nullable().optional().default(null),
  expected_status: z.coerce.number().int().min(100).max(599).default(200),
  expected_keyword: z.string().max(200).nullable().optional().default(null),
  interval_seconds: z.coerce.number().int().min(10).max(86400).default(60),
  timeout_ms: z.coerce.number().int().min(500).max(60000).default(10000),
  slow_threshold_ms: z.coerce.number().int().min(50).max(60000).default(800),
  failure_threshold: z.coerce.number().int().min(1).max(10).default(2),
  recovery_threshold: z.coerce.number().int().min(1).max(10).default(1),
  alert_email: z.string().email().max(255).nullable().optional().or(z.literal('')).transform((v) => v || null),
  tags: z.array(z.string().trim().max(40)).max(10).optional().default([]),
  is_active: z.boolean().optional().default(true),
});

router.get('/', async (req, res, next) => {
  try {
    const { status, search } = req.query;
    const conditions = [];
    const params = [];

    if (status && ['up', 'degraded', 'down', 'paused', 'pending'].includes(status)) {
      params.push(status);
      conditions.push(`m.status = $${params.length}`);
    }

    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      conditions.push(`(m.name ILIKE $${params.length} OR m.url ILIKE $${params.length})`);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const [{ rows }, heartbeatsMap] = await Promise.all([
      query(
        `SELECT
           m.*,
           COALESCE(
             ROUND((SELECT COUNT(*) FILTER (WHERE status IN ('up', 'degraded'))::numeric / NULLIF(COUNT(*), 0) * 100
                    FROM check_results c
                    WHERE c.monitor_id = m.id AND c.checked_at >= NOW() - INTERVAL '24 hours'), 2)::float,
             100
           ) AS uptime_24h,
           COALESCE(
             (SELECT ROUND(AVG(latency_ms))::int
              FROM check_results c
              WHERE c.monitor_id = m.id AND c.checked_at >= NOW() - INTERVAL '24 hours'),
             0
           ) AS avg_latency_24h
         FROM monitors m
         ${whereSql}
         ORDER BY
           CASE m.status WHEN 'down' THEN 0 WHEN 'degraded' THEN 1 WHEN 'pending' THEN 2 WHEN 'up' THEN 3 ELSE 4 END,
           m.name ASC`,
        params
      ),
      getHeartbeatsMap(36),
    ]);

    const data = rows.map((row) => ({
      ...row,
      heartbeats: heartbeatsMap[row.id] || [],
    }));

    res.json({ monitors: data });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const { rows } = await query(`SELECT * FROM monitors WHERE id = $1`, [id]);
    if (!rows[0]) return res.status(404).json({ error: 'Monitor not found' });
    res.json({ monitor: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/metrics', async (req, res, next) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const { rows } = await query(`SELECT id FROM monitors WHERE id = $1`, [id]);
    if (!rows[0]) return res.status(404).json({ error: 'Monitor not found' });
    const metrics = await getMonitorMetrics(id, req.query.hours || 24);
    res.json(metrics);
  } catch (err) {
    next(err);
  }
});

router.get('/:id/checks', async (req, res, next) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 250);
    const { rows } = await query(
      `SELECT id, monitor_id, checked_at, status, status_code, latency_ms, is_slow, response_size_bytes, error_message
       FROM check_results
       WHERE monitor_id = $1
       ORDER BY checked_at DESC
       LIMIT $2`,
      [id, limit]
    );
    res.json({ checks: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const parsed = monitorSchema.parse(req.body);
    await validateTargetUrl(parsed.url);

    const status = parsed.is_active ? 'pending' : 'paused';
    const { rows } = await query(
      `INSERT INTO monitors
         (name, url, method, headers, body, expected_status, expected_keyword,
          interval_seconds, timeout_ms, slow_threshold_ms, failure_threshold,
          recovery_threshold, alert_email, tags, is_active, status, next_run_at)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,NOW())
       RETURNING *`,
      [
        parsed.name,
        parsed.url,
        parsed.method,
        JSON.stringify(parsed.headers),
        parsed.body,
        parsed.expected_status,
        parsed.expected_keyword,
        parsed.interval_seconds,
        parsed.timeout_ms,
        parsed.slow_threshold_ms,
        parsed.failure_threshold,
        parsed.recovery_threshold,
        parsed.alert_email,
        parsed.tags,
        parsed.is_active,
        status,
      ]
    );

    await cacheInvalidatePrefix('analytics:');
    await publishEvent({ type: 'monitor.created', monitor: rows[0] });
    res.status(201).json({ monitor: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const validated = monitorSchema.partial().parse(req.body);
    // Only apply fields the caller sent, so schema defaults never overwrite saved values.
    const parsed = Object.fromEntries(
      Object.entries(validated).filter(([key]) => Object.hasOwn(req.body, key))
    );
    if (parsed.url) {
      await validateTargetUrl(parsed.url);
    }

    const { rows: existingRows } = await query(`SELECT * FROM monitors WHERE id = $1`, [id]);
    if (!existingRows[0]) return res.status(404).json({ error: 'Monitor not found' });
    const existing = existingRows[0];

    const isActive = parsed.is_active !== undefined ? parsed.is_active : existing.is_active;
    const status = isActive
      ? existing.status === 'paused'
        ? 'pending'
        : existing.status
      : 'paused';

    const { rows } = await query(
      `UPDATE monitors
       SET name = $1,
           url = $2,
           method = $3,
           headers = $4::jsonb,
           body = $5,
           expected_status = $6,
           expected_keyword = $7,
           interval_seconds = $8,
           timeout_ms = $9,
           slow_threshold_ms = $10,
           failure_threshold = $11,
           recovery_threshold = $12,
           alert_email = $13,
           tags = $14,
           is_active = $15,
           status = $16,
           updated_at = NOW()
       WHERE id = $17
       RETURNING *`,
      [
        parsed.name ?? existing.name,
        parsed.url ?? existing.url,
        parsed.method ?? existing.method,
        JSON.stringify(parsed.headers ?? existing.headers ?? {}),
        parsed.body !== undefined ? parsed.body : existing.body,
        parsed.expected_status ?? existing.expected_status,
        parsed.expected_keyword !== undefined ? parsed.expected_keyword : existing.expected_keyword,
        parsed.interval_seconds ?? existing.interval_seconds,
        parsed.timeout_ms ?? existing.timeout_ms,
        parsed.slow_threshold_ms ?? existing.slow_threshold_ms,
        parsed.failure_threshold ?? existing.failure_threshold,
        parsed.recovery_threshold ?? existing.recovery_threshold,
        parsed.alert_email !== undefined ? parsed.alert_email : existing.alert_email,
        parsed.tags ?? existing.tags ?? [],
        isActive,
        status,
        id,
      ]
    );

    await cacheInvalidatePrefix('analytics:');
    await publishEvent({ type: 'monitor.updated', monitor: rows[0] });
    res.json({ monitor: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/toggle', async (req, res, next) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const { rows: existing } = await query(`SELECT * FROM monitors WHERE id = $1`, [id]);
    if (!existing[0]) return res.status(404).json({ error: 'Monitor not found' });

    const nextActive = !existing[0].is_active;
    const nextStatus = nextActive ? 'pending' : 'paused';
    const { rows } = await query(
      `UPDATE monitors
       SET is_active = $1, status = $2, consecutive_failures = 0, consecutive_successes = 0, next_run_at = NOW(), updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [nextActive, nextStatus, id]
    );
    await cacheInvalidatePrefix('analytics:');
    await publishEvent({ type: 'monitor.updated', monitor: rows[0] });
    res.json({ monitor: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/check', async (req, res, next) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const { rows } = await query(`SELECT * FROM monitors WHERE id = $1`, [id]);
    if (!rows[0]) return res.status(404).json({ error: 'Monitor not found' });
    const outcome = await runExclusive(id);
    if (!outcome) return res.status(409).json({ error: 'A check is already running for this monitor' });
    res.json(outcome);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const { rowCount } = await query(`DELETE FROM monitors WHERE id = $1`, [id]);
    if (!rowCount) return res.status(404).json({ error: 'Monitor not found' });
    await cacheInvalidatePrefix('analytics:');
    await publishEvent({ type: 'monitor.deleted', monitorId: id });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export default router;
