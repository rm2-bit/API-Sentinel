import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { config } from './config.js';
import { logger } from './logger.js';
import { blockCrossSiteWrites, requireAuth } from './security.js';
import healthRouter from './routes/health.js';
import monitorsRouter from './routes/monitors.js';
import analyticsRouter from './routes/analytics.js';
import incidentsRouter from './routes/incidents.js';
import alertsRouter from './routes/alerts.js';
import reportsRouter from './routes/reports.js';
import streamRouter from './routes/stream.js';

export function createApp() {
  const app = express();

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: config.corsOrigins.length ? config.corsOrigins : false,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/api', (_req, res) => {
    res.json({
      name: 'API Sentinel',
      version: '1.0.0',
      docs: '/api/health',
    });
  });

  // Built-in synthetic target endpoints for immediate live self-testing & demos
  app.get('/api/synthetic/healthy', (_req, res) => {
    const jitter = Math.floor(Math.random() * 65) + 25;
    setTimeout(() => {
      res.json({ status: 'ok', region: 'us-east-1', latency_target_ms: jitter });
    }, jitter);
  });

  app.get('/api/synthetic/slow', (_req, res) => {
    const delay = Math.floor(Math.random() * 600) + 750;
    setTimeout(() => {
      res.json({ status: 'ok', note: 'simulated slow database query', delay_ms: delay });
    }, delay);
  });

  app.get('/api/synthetic/flaky', (_req, res) => {
    const fail = Math.random() < 0.35;
    setTimeout(() => {
      if (fail) {
        return res.status(503).json({ status: 'error', message: 'Upstream gateway unavailable' });
      }
      res.json({ status: 'ok', note: 'intermittent service healthy' });
    }, 110);
  });

  app.get('/api/synthetic/down', (_req, res) => {
    res.status(500).json({ status: 'error', message: 'Simulated internal server failure' });
  });

  app.use('/api/health', healthRouter);
  app.use('/api', requireAuth, blockCrossSiteWrites);
  app.use('/api/monitors', monitorsRouter);
  app.use('/api/analytics', analyticsRouter);
  app.use('/api/incidents', incidentsRouter);
  app.use('/api/alerts', alertsRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/stream', streamRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Route not found' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof ZodError) {
      return res.status(400).json({
        error: 'Validation failed',
        details: err.issues.map((e) => ({ path: e.path.join('.'), message: e.message })),
      });
    }

    if (err.type && err.status >= 400 && err.status < 500) {
      return res.status(err.status).json({ error: 'Invalid request body' });
    }

    if (err.message && (err.message.includes('URL') || err.message.includes('private') || err.message.includes('loopback'))) {
      return res.status(400).json({ error: err.message });
    }

    logger.error('Unhandled request error', { error: err.message });
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
