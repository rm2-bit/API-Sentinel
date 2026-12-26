import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { acknowledgeIncident, resolveIncident } from '../services/incidentService.js';

const router = Router();
const uuidSchema = z.string().uuid();

router.get('/', async (req, res, next) => {
  try {
    const { status, severity } = req.query;
    const conditions = [];
    const params = [];

    if (status && ['open', 'acknowledged', 'resolved'].includes(status)) {
      params.push(status);
      conditions.push(`i.status = $${params.length}`);
    }
    if (severity && ['critical', 'warning'].includes(severity)) {
      params.push(severity);
      conditions.push(`i.severity = $${params.length}`);
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await query(
      `SELECT i.*, m.name AS monitor_name, m.url AS monitor_url, m.method AS monitor_method
       FROM incidents i
       JOIN monitors m ON m.id = i.monitor_id
       ${whereSql}
       ORDER BY
         CASE i.status WHEN 'open' THEN 0 WHEN 'acknowledged' THEN 1 ELSE 2 END,
         i.started_at DESC
       LIMIT 100`,
      params
    );

    res.json({ incidents: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/acknowledge', async (req, res, next) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const updated = await acknowledgeIncident(id);
    if (!updated) return res.status(404).json({ error: 'Open incident not found' });
    res.json({ incident: updated });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/resolve', async (req, res, next) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const updated = await resolveIncident(id);
    if (!updated) return res.status(404).json({ error: 'Incident not found' });
    res.json({ incident: updated });
  } catch (err) {
    next(err);
  }
});

export default router;
