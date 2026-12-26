import { query } from '../db.js';
import { cacheGet, cacheSet } from '../redis.js';

function clampHours(hours) {
  const n = Number(hours);
  if (!Number.isFinite(n) || n <= 0) return 24;
  return Math.min(Math.max(Math.round(n), 1), 24 * 30);
}

function getBucketSeconds(hours) {
  if (hours <= 6) return 300;       // 5 min
  if (hours <= 24) return 1800;     // 30 min
  if (hours <= 168) return 7200;    // 2 hour
  return 21600;                     // 6 hour
}

export async function getOverviewAnalytics(rawHours = 24) {
  const hours = clampHours(rawHours);
  const cacheKey = `analytics:overview:${hours}`;
  const cached = await cacheGet(cacheKey);
  if (cached) return cached;

  const bucketSec = getBucketSeconds(hours);

  const [monitorCountsRes, checkStatsRes, openIncidentsRes, timeSeriesRes, slowEndpointsRes, recentChecksRes] =
    await Promise.all([
      query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'up')::int AS up,
          COUNT(*) FILTER (WHERE status = 'degraded')::int AS degraded,
          COUNT(*) FILTER (WHERE status = 'down')::int AS down,
          COUNT(*) FILTER (WHERE status = 'paused')::int AS paused,
          COUNT(*) FILTER (WHERE status = 'pending')::int AS pending
        FROM monitors
      `),
      query(
        `SELECT
           COUNT(*)::int AS total_checks,
           COUNT(*) FILTER (WHERE status IN ('up', 'degraded'))::int AS healthy_checks,
           COUNT(*) FILTER (WHERE status = 'down')::int AS failed_checks,
           COUNT(*) FILTER (WHERE is_slow = TRUE)::int AS slow_checks,
           COALESCE(ROUND(AVG(latency_ms))::int, 0) AS avg_latency_ms,
           COALESCE(ROUND(PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY latency_ms))::int, 0) AS p50_latency_ms,
           COALESCE(ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY latency_ms))::int, 0) AS p95_latency_ms,
           COALESCE(ROUND(PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY latency_ms))::int, 0) AS p99_latency_ms
         FROM check_results
         WHERE checked_at >= NOW() - ($1 || ' hours')::interval`,
        [hours]
      ),
      query(`
        SELECT COUNT(*)::int AS open_incidents,
               COUNT(*) FILTER (WHERE severity = 'critical')::int AS critical_incidents,
               COUNT(*) FILTER (WHERE severity = 'warning')::int AS warning_incidents
        FROM incidents
        WHERE status IN ('open', 'acknowledged')
      `),
      query(
        `SELECT
           to_timestamp(floor(extract(epoch from checked_at) / $2) * $2) AS bucket,
           COUNT(*)::int AS checks,
           COUNT(*) FILTER (WHERE status = 'down')::int AS failures,
           ROUND(AVG(latency_ms))::int AS avg_latency_ms,
           ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY latency_ms))::int AS p95_latency_ms,
           ROUND((COUNT(*) FILTER (WHERE status IN ('up', 'degraded'))::numeric / NULLIF(COUNT(*), 0)) * 100, 2)::float AS uptime_pct
         FROM check_results
         WHERE checked_at >= NOW() - ($1 || ' hours')::interval
         GROUP BY bucket
         ORDER BY bucket ASC`,
        [hours, bucketSec]
      ),
      query(
        `SELECT
           m.id,
           m.name,
           m.url,
           m.method,
           m.status,
           m.slow_threshold_ms,
           COUNT(c.id)::int AS checks,
           COUNT(c.id) FILTER (WHERE c.status = 'down')::int AS failures,
           COUNT(c.id) FILTER (WHERE c.is_slow = TRUE)::int AS slow_count,
           COALESCE(ROUND(AVG(c.latency_ms))::int, 0) AS avg_latency_ms,
           COALESCE(ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY c.latency_ms))::int, 0) AS p95_latency_ms,
           COALESCE(ROUND((COUNT(c.id) FILTER (WHERE c.status IN ('up', 'degraded'))::numeric / NULLIF(COUNT(c.id), 0)) * 100, 2)::float, 100) AS uptime_pct
         FROM monitors m
         LEFT JOIN check_results c
           ON c.monitor_id = m.id AND c.checked_at >= NOW() - ($1 || ' hours')::interval
         GROUP BY m.id
         ORDER BY failures DESC, slow_count DESC, p95_latency_ms DESC
         LIMIT 6`,
        [hours]
      ),
      query(`
        SELECT c.id, c.monitor_id, m.name AS monitor_name, m.method, c.checked_at,
               c.status, c.status_code, c.latency_ms, c.is_slow, c.error_message
        FROM check_results c
        JOIN monitors m ON m.id = c.monitor_id
        ORDER BY c.checked_at DESC
        LIMIT 15
      `),
    ]);

  const counts = monitorCountsRes.rows[0];
  const stats = checkStatsRes.rows[0];
  const uptimePct =
    stats.total_checks > 0
      ? Number(((stats.healthy_checks / stats.total_checks) * 100).toFixed(2))
      : 100;

  const payload = {
    periodHours: hours,
    monitors: counts,
    metrics: {
      totalChecks: stats.total_checks,
      healthyChecks: stats.healthy_checks,
      failedChecks: stats.failed_checks,
      slowChecks: stats.slow_checks,
      uptimePct,
      avgLatencyMs: stats.avg_latency_ms,
      p50LatencyMs: stats.p50_latency_ms,
      p95LatencyMs: stats.p95_latency_ms,
      p99LatencyMs: stats.p99_latency_ms,
    },
    incidents: openIncidentsRes.rows[0],
    timeSeries: timeSeriesRes.rows,
    problemEndpoints: slowEndpointsRes.rows,
    recentChecks: recentChecksRes.rows,
    generatedAt: new Date().toISOString(),
  };

  await cacheSet(cacheKey, payload, 10);
  return payload;
}

export async function getMonitorMetrics(monitorId, rawHours = 24) {
  const hours = clampHours(rawHours);
  const cacheKey = `analytics:monitor:${monitorId}:${hours}`;
  const cached = await cacheGet(cacheKey);
  if (cached) return cached;

  const bucketSec = getBucketSeconds(hours);

  const [statsRes, seriesRes, heartbeatRes, incidentsRes] = await Promise.all([
    query(
      `SELECT
         COUNT(*)::int AS total_checks,
         COUNT(*) FILTER (WHERE status IN ('up', 'degraded'))::int AS healthy_checks,
         COUNT(*) FILTER (WHERE status = 'down')::int AS failed_checks,
         COUNT(*) FILTER (WHERE is_slow = TRUE)::int AS slow_checks,
         COALESCE(ROUND(AVG(latency_ms))::int, 0) AS avg_latency_ms,
         COALESCE(MIN(latency_ms)::int, 0) AS min_latency_ms,
         COALESCE(MAX(latency_ms)::int, 0) AS max_latency_ms,
         COALESCE(ROUND(PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY latency_ms))::int, 0) AS p50_latency_ms,
         COALESCE(ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY latency_ms))::int, 0) AS p95_latency_ms,
         COALESCE(ROUND(PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY latency_ms))::int, 0) AS p99_latency_ms
       FROM check_results
       WHERE monitor_id = $1 AND checked_at >= NOW() - ($2 || ' hours')::interval`,
      [monitorId, hours]
    ),
    query(
      `SELECT
         to_timestamp(floor(extract(epoch from checked_at) / $3) * $3) AS bucket,
         COUNT(*)::int AS checks,
         COUNT(*) FILTER (WHERE status = 'down')::int AS failures,
         ROUND(AVG(latency_ms))::int AS avg_latency_ms,
         ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY latency_ms))::int AS p95_latency_ms
       FROM check_results
       WHERE monitor_id = $1 AND checked_at >= NOW() - ($2 || ' hours')::interval
       GROUP BY bucket
       ORDER BY bucket ASC`,
      [monitorId, hours, bucketSec]
    ),
    query(
      `SELECT id, checked_at, status, status_code, latency_ms, is_slow, error_message
       FROM check_results
       WHERE monitor_id = $1
       ORDER BY checked_at DESC
       LIMIT 40`,
      [monitorId]
    ),
    query(
      `SELECT * FROM incidents
       WHERE monitor_id = $1
       ORDER BY started_at DESC
       LIMIT 10`,
      [monitorId]
    ),
  ]);

  const stats = statsRes.rows[0];
  const uptimePct =
    stats.total_checks > 0
      ? Number(((stats.healthy_checks / stats.total_checks) * 100).toFixed(2))
      : 100;

  const payload = {
    periodHours: hours,
    stats: { ...stats, uptimePct },
    timeSeries: seriesRes.rows,
    heartbeats: heartbeatRes.rows.reverse(),
    incidents: incidentsRes.rows,
  };

  await cacheSet(cacheKey, payload, 10);
  return payload;
}

export async function getHeartbeatsMap(limitPerMonitor = 36) {
  const { rows } = await query(
    `SELECT h.*
     FROM monitors m
     CROSS JOIN LATERAL (
       SELECT monitor_id, status, latency_ms, status_code, checked_at, is_slow
       FROM check_results
       WHERE monitor_id = m.id
       ORDER BY checked_at DESC
       LIMIT $1
     ) h
     ORDER BY h.monitor_id, h.checked_at ASC`,
    [limitPerMonitor]
  );

  const map = {};
  for (const row of rows) {
    if (!map[row.monitor_id]) map[row.monitor_id] = [];
    map[row.monitor_id].push(row);
  }
  return map;
}
