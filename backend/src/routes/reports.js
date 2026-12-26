import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import {
  generateUptimeReport,
  reportToCsv,
  reportToHtml,
} from '../services/reportService.js';

const router = Router();
const uuidSchema = z.string().uuid();

const generateSchema = z.object({
  title: z.string().trim().max(180).optional(),
  period_hours: z.coerce.number().int().min(1).max(2160).default(24),
  monitor_ids: z.array(z.string().uuid()).optional().nullable(),
});

router.get('/', async (_req, res, next) => {
  try {
    const { rows } = await query(`
      SELECT id, title, period_hours, range_start, range_end, summary, created_at
      FROM report_snapshots
      ORDER BY created_at DESC
      LIMIT 30
    `);
    res.json({ reports: rows });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const { rows } = await query(`SELECT * FROM report_snapshots WHERE id = $1`, [id]);
    if (!rows[0]) return res.status(404).json({ error: 'Report not found' });
    res.json({ report: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/export', async (req, res, next) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const format = String(req.query.format || 'csv').toLowerCase();
    const { rows } = await query(`SELECT * FROM report_snapshots WHERE id = $1`, [id]);
    if (!rows[0]) return res.status(404).json({ error: 'Report not found' });
    const report = rows[0];

    const slug = report.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50);

    if (format === 'json') {
      res.setHeader('Content-Disposition', `attachment; filename="${slug}.json"`);
      return res.json(report);
    }
    if (format === 'html') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(reportToHtml(report));
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${slug}.csv"`);
    return res.send(reportToCsv(report));
  } catch (err) {
    next(err);
  }
});

router.post('/generate', async (req, res, next) => {
  try {
    const parsed = generateSchema.parse(req.body || {});
    const report = await generateUptimeReport({
      title: parsed.title,
      periodHours: parsed.period_hours,
      monitorIds: parsed.monitor_ids,
    });
    res.status(201).json({ report });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const id = uuidSchema.parse(req.params.id);
    const { rowCount } = await query(`DELETE FROM report_snapshots WHERE id = $1`, [id]);
    if (!rowCount) return res.status(404).json({ error: 'Report not found' });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export default router;
