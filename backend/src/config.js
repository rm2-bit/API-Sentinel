import 'dotenv/config';

const parseBool = (val, fallback = false) => {
  if (val === undefined || val === '') return fallback;
  return ['true', '1', 'yes', 'on'].includes(String(val).toLowerCase());
};

const parseIntSafe = (val, fallback) => {
  const n = Number.parseInt(val, 10);
  return Number.isFinite(n) ? n : fallback;
};

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: parseIntSafe(process.env.PORT, 4000),
  // Empty means same-origin only.
  corsOrigins: (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s !== '*'),
  auth: {
    user: process.env.AUTH_USER || 'admin',
    password: process.env.AUTH_PASSWORD || '',
  },
  databaseUrl:
    process.env.DATABASE_URL ||
    'postgresql://sentinel:sentinel@localhost:5432/api_sentinel',
  redisUrl: process.env.REDIS_URL || 'redis://localhost:6379',
  scheduler: {
    enabled: parseBool(process.env.SCHEDULER_ENABLED, true),
    tickMs: parseIntSafe(process.env.SCHEDULER_TICK_MS, 5000),
    concurrency: parseIntSafe(process.env.SCHEDULER_CONCURRENCY, 8),
    lockTtlSeconds: parseIntSafe(process.env.LOCK_TTL_SECONDS, 30),
  },
  security: {
    blockPrivateIps: parseBool(process.env.BLOCK_PRIVATE_IPS, false),
  },
  retentionDays: parseIntSafe(process.env.RETENTION_DAYS, 30),
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: parseIntSafe(process.env.SMTP_PORT, 587),
    secure: parseBool(process.env.SMTP_SECURE, false),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'API Sentinel <alerts@apisentinel.local>',
  },
  defaultAlertEmail: process.env.DEFAULT_ALERT_EMAIL || 'oncall@apisentinel.local',
};
