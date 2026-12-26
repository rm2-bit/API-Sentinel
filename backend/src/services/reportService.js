import { query } from '../db.js';

function escapeCsv(val) {
  let s = val == null ? '' : String(val);
  // Stop spreadsheet apps treating user text as a formula.
  if (typeof val === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function generateUptimeReport({ title, periodHours = 24, monitorIds = null }) {
  const hours = Math.min(Math.max(Number(periodHours) || 24, 1), 24 * 90);
  const rangeEnd = new Date();
  const rangeStart = new Date(rangeEnd.getTime() - hours * 3600 * 1000);

  const params = [rangeStart.toISOString(), rangeEnd.toISOString()];
  let filterSql = '';
  if (Array.isArray(monitorIds) && monitorIds.length > 0) {
    params.push(monitorIds);
    filterSql = `WHERE m.id = ANY($3::uuid[])`;
  }

  const { rows: monitorStats } = await query(
    `SELECT
       m.id,
       m.name,
       m.url,
       m.method,
       m.status AS current_status,
       m.slow_threshold_ms,
       COUNT(c.id)::int AS total_checks,
       COUNT(c.id) FILTER (WHERE c.status IN ('up', 'degraded'))::int AS successful_checks,
       COUNT(c.id) FILTER (WHERE c.status = 'down')::int AS failed_checks,
       COUNT(c.id) FILTER (WHERE c.is_slow = TRUE)::int AS slow_checks,
       COALESCE(ROUND(AVG(c.latency_ms))::int, 0) AS avg_latency_ms,
       COALESCE(ROUND(PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY c.latency_ms))::int, 0) AS p50_latency_ms,
       COALESCE(ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY c.latency_ms))::int, 0) AS p95_latency_ms,
       COALESCE(ROUND(PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY c.latency_ms))::int, 0) AS p99_latency_ms,
       ROUND((COUNT(c.id) FILTER (WHERE c.status IN ('up', 'degraded'))::numeric / NULLIF(COUNT(c.id), 0)) * 100, 3)::float AS uptime_pct,
       (SELECT COUNT(*)::int FROM incidents i
        WHERE i.monitor_id = m.id AND i.started_at <= $2::timestamptz
          AND (i.resolved_at IS NULL OR i.resolved_at >= $1::timestamptz)) AS incident_count,
       (SELECT COALESCE(SUM(EXTRACT(EPOCH FROM
                 LEAST(COALESCE(i.resolved_at, $2::timestamptz), $2::timestamptz)
                 - GREATEST(i.started_at, $1::timestamptz))), 0)::int
        FROM incidents i
        WHERE i.monitor_id = m.id AND i.severity = 'critical' AND i.started_at <= $2::timestamptz
          AND (i.resolved_at IS NULL OR i.resolved_at >= $1::timestamptz)) AS downtime_seconds
     FROM monitors m
     LEFT JOIN check_results c
       ON c.monitor_id = m.id AND c.checked_at >= $1 AND c.checked_at <= $2
     ${filterSql}
     GROUP BY m.id
     ORDER BY uptime_pct ASC NULLS LAST, m.name ASC`,
    params
  );

  const totalChecks = monitorStats.reduce((sum, m) => sum + m.total_checks, 0);
  const successfulChecks = monitorStats.reduce((sum, m) => sum + m.successful_checks, 0);
  const failedChecks = monitorStats.reduce((sum, m) => sum + m.failed_checks, 0);
  const slowChecks = monitorStats.reduce((sum, m) => sum + m.slow_checks, 0);
  const totalIncidents = monitorStats.reduce((sum, m) => sum + m.incident_count, 0);
  const totalDowntimeSeconds = monitorStats.reduce((sum, m) => sum + m.downtime_seconds, 0);
  const avgLatencyMs =
    totalChecks > 0
      ? Math.round(monitorStats.reduce((sum, m) => sum + m.avg_latency_ms * m.total_checks, 0) / totalChecks)
      : 0;
  const overallUptimePct =
    totalChecks > 0 ? Number(((successfulChecks / totalChecks) * 100).toFixed(3)) : null;

  const summary = {
    monitorCount: monitorStats.length,
    totalChecks,
    successfulChecks,
    failedChecks,
    slowChecks,
    totalIncidents,
    totalDowntimeSeconds,
    avgLatencyMs,
    overallUptimePct,
    slaTargetPct: 99.9,
    slaMet: overallUptimePct !== null && overallUptimePct >= 99.9,
  };

  const reportTitle =
    title?.trim() ||
    `Uptime Report (${hours <= 48 ? `${hours}h` : `${Math.round(hours / 24)}d`}) - ${rangeEnd.toISOString().slice(0, 10)}`;

  const { rows } = await query(
    `INSERT INTO report_snapshots (title, period_hours, range_start, range_end, summary, monitors_data)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)
     RETURNING *`,
    [
      reportTitle,
      hours,
      rangeStart.toISOString(),
      rangeEnd.toISOString(),
      JSON.stringify(summary),
      JSON.stringify(monitorStats),
    ]
  );

  return rows[0];
}

export function reportToCsv(report) {
  const headers = [
    'Monitor',
    'Method',
    'URL',
    'Current Status',
    'Uptime %',
    'Total Checks',
    'Failed Checks',
    'Slow Checks',
    'Avg Latency (ms)',
    'P95 Latency (ms)',
    'P99 Latency (ms)',
    'Incidents',
    'Downtime (s)',
  ];
  const rows = (report.monitors_data || []).map((m) =>
    [
      m.name,
      m.method,
      m.url,
      m.current_status,
      m.uptime_pct,
      m.total_checks,
      m.failed_checks,
      m.slow_checks,
      m.avg_latency_ms,
      m.p95_latency_ms,
      m.p99_latency_ms,
      m.incident_count,
      m.downtime_seconds,
    ]
      .map(escapeCsv)
      .join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}

export function reportToHtml(report) {
  const s = report.summary;
  const rowsHtml = (report.monitors_data || [])
    .map(
      (m) => `
      <tr>
        <td><strong>${escapeHtml(m.name)}</strong><br><small style="color:#64748b">${escapeHtml(m.method)} ${escapeHtml(m.url)}</small></td>
        <td>${m.uptime_pct == null ? 'No data' : `${escapeHtml(m.uptime_pct)}%`}</td>
        <td>${escapeHtml(m.total_checks)}</td>
        <td>${escapeHtml(m.failed_checks)}</td>
        <td>${escapeHtml(m.slow_checks)}</td>
        <td>${escapeHtml(m.avg_latency_ms)} ms</td>
        <td>${escapeHtml(m.p95_latency_ms)} ms</td>
        <td>${escapeHtml(m.incident_count)}</td>
        <td>${escapeHtml((m.downtime_seconds / 60).toFixed(1))} min</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(report.title)} - API Sentinel</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0f172a; margin: 32px; background: #fff; }
  h1 { margin: 0 0 4px; font-size: 24px; }
  .meta { color: #64748b; font-size: 13px; margin-bottom: 24px; }
  .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px; }
  .card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; }
  .label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; }
  .value { font-size: 22px; font-weight: 700; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #e2e8f0; }
  th { background: #f8fafc; font-size: 11px; text-transform: uppercase; color: #475569; }
</style>
</head>
<body>
  <h1>${escapeHtml(report.title)}</h1>
  <div class="meta">Generated by API Sentinel &middot; Window: ${escapeHtml(new Date(report.range_start).toUTCString())} to ${escapeHtml(new Date(report.range_end).toUTCString())}</div>
  <div class="grid">
    <div class="card"><div class="label">Overall Uptime</div><div class="value">${s.overallUptimePct == null ? 'No data' : `${escapeHtml(s.overallUptimePct)}%`}</div></div>
    <div class="card"><div class="label">Total Checks</div><div class="value">${escapeHtml(s.totalChecks)}</div></div>
    <div class="card"><div class="label">Avg Latency</div><div class="value">${escapeHtml(s.avgLatencyMs)} ms</div></div>
    <div class="card"><div class="label">Incidents</div><div class="value">${escapeHtml(s.totalIncidents)}</div></div>
  </div>
  <table>
    <thead>
      <tr><th>Endpoint</th><th>Uptime</th><th>Checks</th><th>Failed</th><th>Slow</th><th>Avg</th><th>P95</th><th>Incidents</th><th>Downtime</th></tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;
}
