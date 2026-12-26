import crypto from 'node:crypto';
import { query } from '../db.js';
import { acquireLock, releaseLock } from '../redis.js';
import { config } from '../config.js';
import { logger } from '../logger.js';
import { runMonitorCheck } from './monitorEngine.js';

let timer = null;
let cleanupTimer = null;
let isTicking = false;
const activeJobs = new Set();

// Returns null when another run holds the lock or the monitor no longer needs a check.
export async function runExclusive(monitorId, { onlyIfDue = false } = {}) {
  const lockKey = `lock:monitor:${monitorId}`;
  const token = crypto.randomUUID();
  // The longest timeout is 60s, so the lock must outlive it.
  const ttl = Math.max(config.scheduler.lockTtlSeconds, 90);
  if (!(await acquireLock(lockKey, token, ttl))) return null;

  try {
    // Re-read under the lock so counters are never stale.
    const { rows } = await query(
      `SELECT * FROM monitors WHERE id = $1
       AND ($2::boolean = FALSE OR (is_active AND next_run_at <= NOW()))`,
      [monitorId, onlyIfDue]
    );
    return rows[0] ? await runMonitorCheck(rows[0]) : null;
  } finally {
    await releaseLock(lockKey, token);
  }
}

async function tick() {
  if (isTicking) return;
  isTicking = true;

  try {
    const capacity = config.scheduler.concurrency - activeJobs.size;
    if (capacity <= 0) return;

    const { rows: dueMonitors } = await query(
      `SELECT * FROM monitors
       WHERE is_active = TRUE
         AND next_run_at <= NOW()
       ORDER BY next_run_at ASC
       LIMIT $1`,
      [capacity]
    );

    for (const monitor of dueMonitors) {
      if (activeJobs.has(monitor.id)) continue;
      activeJobs.add(monitor.id);
      runExclusive(monitor.id, { onlyIfDue: true })
        .catch((err) => logger.error('Scheduled check failed', { monitorId: monitor.id, error: err.message }))
        .finally(() => activeJobs.delete(monitor.id));
    }
  } catch (err) {
    logger.error('Scheduler tick error', { error: err.message });
  } finally {
    isTicking = false;
  }
}

async function runRetentionCleanup() {
  try {
    const { rowCount } = await query(
      `DELETE FROM check_results WHERE checked_at < NOW() - ($1 || ' days')::interval`,
      [config.retentionDays]
    );
    if (rowCount > 0) {
      logger.info('Pruned expired check results', { rowCount, retentionDays: config.retentionDays });
    }
  } catch (err) {
    logger.warn('Retention cleanup failed', { error: err.message });
  }
}

export function startScheduler() {
  if (!config.scheduler.enabled) {
    logger.info('Scheduler disabled by configuration');
    return;
  }
  if (timer) return;

  logger.info('Starting distributed monitor scheduler', {
    tickMs: config.scheduler.tickMs,
    concurrency: config.scheduler.concurrency,
  });

  timer = setInterval(tick, config.scheduler.tickMs);
  cleanupTimer = setInterval(runRetentionCleanup, 6 * 3600 * 1000);
  // Run first tick shortly after startup
  setTimeout(tick, 1500);
  runRetentionCleanup();
}

export function stopScheduler() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}
