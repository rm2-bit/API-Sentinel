import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { sendEmailAlert } from '../services/alertService.js';
import { config } from '../config.js';

const router = Router();
const uuidSchema = z.string().uuid();

const ruleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  monitor_id: z.string().uuid().nullable().optional().default(null),
  trigger_type: z.enum(['down', 'degraded', 'recovery']),
  recipient_email: z.string().email().max(255),
  cooldown_minutes: z.coerce.number().int().min(1).max(1440).default(15),
  enabled: z.boolean().optional().default(true),
});

router.get('/config', (_req, res) => {
  res.json({
    smtpConfigured: Boolean(config.smtp.host && config.smtp.port),
    smtpHost: config.smtp.host || null,
    from: config.smtp.from,
  });
});

router.get('/rules', async (_req, res, next) => {
  try {
    const { rows } = await query(`
      SELECT r.*, m.name AS monitor_name
      FROM alert_rules r
      LEFT JOIN monitors m ON m.id = r.monitor_id
      ORDER BY r.created_at DESC
    `);
    res.json({ rules: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/rules', async (req, res, next) => {
  try {
    const parsed = ruleSchema.parse(req.body);
    const { rows } = await query(
      `INSERT INTO alert_rules (name, monitor_id, trigger_type, recipient_email, cooldown_minutes, enabled)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        parsed.name,
        parsed.monitor_id,
        parsed.trigger_type,
        parsed.recipient_email,
        parsed.cooldown_minutes,
        parsed.enabled,
      ]
    );
    res.status(201).json({ rule: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post('/rules/:id/toggle', async (req, res, next) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const { rows } = await query(
      `UPDATE alert_rules SET enabled = NOT enabled WHERE id = $1 RETURNING *`,
      [id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Alert rule not found' });
    res.json({ rule: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.delete('/rules/:id', async (req, res, next) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const { rowCount } = await query(`DELETE FROM alert_rules WHERE id = $1`, [id]);
    if (!rowCount) return res.status(404).json({ error: 'Alert rule not found' });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

router.get('/logs', async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const { rows } = await query(
      `SELECT l.*, m.name AS monitor_name
       FROM alert_logs l
       LEFT JOIN monitors m ON m.id = l.monitor_id
       ORDER BY l.sent_at DESC
       LIMIT $1`,
      [limit]
    );
    res.json({ logs: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/test', async (req, res, next) => {
  try {
    const { recipient_email } = z
      .object({ recipient_email: z.string().email().max(255) })
      .parse(req.body);

    const log = await sendEmailAlert({
      recipient: recipient_email,
      eventType: 'test',
      monitor: {
        id: null,
        name: 'API Sentinel Verification',
        method: 'GET',
        url: 'https://sentinel.local/health',
      },
      check: { status_code: 200, latency_ms: 42 },
    });

    res.json({ alert: log });
  } catch (err) {
    next(err);
  }
});

export default router;
