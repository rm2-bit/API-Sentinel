import 'dotenv/config';
import { pool, runMigrations, closeDb } from '../src/db.js';
import { config } from '../src/config.js';

const baseUrl = process.env.SYNTHETIC_BASE_URL || `http://127.0.0.1:${config.port}`;

const seedMonitors = [
  {
    name: 'Auth Gateway API',
    url: `${baseUrl}/api/synthetic/healthy`,
    method: 'GET',
    expected_status: 200,
    expected_keyword: '"status":"ok"',
    interval_seconds: 30,
    slow_threshold_ms: 400,
    failure_threshold: 2,
    tags: ['core', 'auth'],
    profile: 'healthy',
  },
  {
    name: 'Payments Webhook',
    url: `${baseUrl}/api/synthetic/slow`,
    method: 'GET',
    expected_status: 200,
    expected_keyword: null,
    interval_seconds: 45,
    slow_threshold_ms: 650,
    failure_threshold: 2,
    tags: ['billing', 'critical'],
    profile: 'slow',
  },
  {
    name: 'Search Index Cluster',
    url: `${baseUrl}/api/synthetic/flaky`,
    method: 'GET',
    expected_status: 200,
    expected_keyword: null,
    interval_seconds: 30,
    slow_threshold_ms: 500,
    failure_threshold: 2,
    tags: ['search', 'edge'],
    profile: 'flaky',
  },
  {
    name: 'Notifications Worker',
    url: `${baseUrl}/api/synthetic/healthy`,
    method: 'GET',
    expected_status: 200,
    expected_keyword: 'ok',
    interval_seconds: 60,
    slow_threshold_ms: 500,
    failure_threshold: 2,
    tags: ['messaging'],
    profile: 'healthy',
  },
  {
    name: 'Inventory Sync Service',
    url: `${baseUrl}/api/synthetic/down`,
    method: 'GET',
    expected_status: 200,
    expected_keyword: null,
    interval_seconds: 60,
    slow_threshold_ms: 600,
    failure_threshold: 1,
    tags: ['warehouse', 'legacy'],
    profile: 'down',
  },
];

function sampleMetric(profile, index, total) {
  const recency = index / total;
  if (profile === 'healthy') {
    const latency = 38 + Math.round(Math.sin(index / 4) * 14 + Math.random() * 28);
    return { status: 'up', code: 200, latency, slow: false, err: null };
  }
  if (profile === 'slow') {
    const isSlow = recency > 0.35 && Math.random() < 0.72;
    const latency = isSlow
      ? 720 + Math.round(Math.random() * 580)
      : 210 + Math.round(Math.random() * 190);
    return {
      status: isSlow ? 'degraded' : 'up',
      code: 200,
      latency,
      slow: isSlow,
      err: isSlow ? `Slow response: ${latency}ms exceeded 650ms threshold` : null,
    };
  }
  if (profile === 'flaky') {
    const fail = Math.random() < 0.16;
    if (fail) {
      return { status: 'down', code: 503, latency: 140 + Math.round(Math.random() * 160), slow: false, err: 'Expected HTTP 200, received 503' };
    }
    const latency = 95 + Math.round(Math.random() * 180);
    return { status: 'up', code: 200, latency, slow: false, err: null };
  }
  // down profile
  const isRecentlyDown = recency > 0.78;
  if (isRecentlyDown) {
    return { status: 'down', code: 500, latency: 62 + Math.round(Math.random() * 60), slow: false, err: 'Expected HTTP 200, received 500' };
  }
  return { status: 'up', code: 200, latency: 85 + Math.round(Math.random() * 90), slow: false, err: null };
}

async function seed() {
  await runMigrations();

  const { rows: existing } = await pool.query('SELECT COUNT(*)::int AS count FROM monitors');
  if (existing[0].count > 0) {
    console.log(`Database already has ${existing[0].count} monitors — skipping seed.`);
    return;
  }

  const now = Date.now();
  const points = 48;
  const stepMs = (24 * 3600 * 1000) / points;
  const createdIds = [];

  for (const m of seedMonitors) {
    const { rows } = await pool.query(
      `INSERT INTO monitors
         (name, url, method, expected_status, expected_keyword, interval_seconds,
          slow_threshold_ms, failure_threshold, alert_email, tags, is_active, status, next_run_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE,'pending',NOW())
       RETURNING id`,
      [
        m.name,
        m.url,
        m.method,
        m.expected_status,
        m.expected_keyword,
        m.interval_seconds,
        m.slow_threshold_ms,
        m.failure_threshold,
        config.defaultAlertEmail,
        m.tags,
      ]
    );
    const monitorId = rows[0].id;
    createdIds.push({ id: monitorId, ...m });

    let last = null;
    for (let i = 0; i < points; i++) {
      const checkedAt = new Date(now - (points - 1 - i) * stepMs).toISOString();
      const s = sampleMetric(m.profile, i, points);
      last = { ...s, checkedAt };
      await pool.query(
        `INSERT INTO check_results
           (monitor_id, checked_at, status, status_code, latency_ms, is_slow, response_size_bytes, error_message)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [monitorId, checkedAt, s.status, s.code, s.latency, s.slow, 128 + Math.floor(Math.random() * 64), s.err]
      );
    }

    await pool.query(
      `UPDATE monitors
       SET status = $1,
           last_checked_at = $2,
           last_status_code = $3,
           last_latency_ms = $4,
           last_error = $5,
           consecutive_failures = $6,
           consecutive_successes = $7
       WHERE id = $8`,
      [
        last.status,
        last.checkedAt,
        last.code,
        last.latency,
        last.err,
        last.status === 'down' ? m.failure_threshold : 0,
        last.status === 'up' ? 5 : 0,
        monitorId,
      ]
    );
  }

  const inv = createdIds.find((m) => m.profile === 'down');
  const pay = createdIds.find((m) => m.profile === 'slow');
  const search = createdIds.find((m) => m.profile === 'flaky');

  if (inv) {
    await pool.query(
      `INSERT INTO incidents (monitor_id, severity, status, cause, started_at, last_error)
       VALUES ($1, 'critical', 'open', 'Expected HTTP 200, received 500', NOW() - INTERVAL '42 minutes', 'Simulated internal server failure')`,
      [inv.id]
    );
  }
  if (pay) {
    await pool.query(
      `INSERT INTO incidents (monitor_id, severity, status, cause, started_at, last_error)
       VALUES ($1, 'warning', 'open', 'Latency exceeded 650ms threshold', NOW() - INTERVAL '19 minutes', 'Slow response: 1084ms exceeded 650ms threshold')`,
      [pay.id]
    );
  }
  if (search) {
    await pool.query(
      `INSERT INTO incidents (monitor_id, severity, status, cause, started_at, resolved_at, duration_seconds, last_error)
       VALUES ($1, 'critical', 'resolved', 'Expected HTTP 200, received 503', NOW() - INTERVAL '6 hours', NOW() - INTERVAL '5 hours 48 minutes', 720, 'Upstream gateway unavailable')`,
      [search.id]
    );
  }

  await pool.query(
    `INSERT INTO alert_rules (name, monitor_id, trigger_type, recipient_email, cooldown_minutes, enabled)
     VALUES
       ('Global Outage Pager', NULL, 'down', $1, 15, TRUE),
       ('Latency Degradation Alert', NULL, 'degraded', $1, 30, TRUE),
       ('Service Recovery Notice', NULL, 'recovery', $1, 5, TRUE)`,
    [config.defaultAlertEmail]
  );

  if (inv) {
    await pool.query(
      `INSERT INTO alert_logs (monitor_id, event_type, recipient, subject, body_preview, delivery_status, sent_at)
       VALUES ($1, 'down', $2, '[API Sentinel] ENDPOINT DOWN: Inventory Sync Service', 'Outage detected on Inventory Sync Service — HTTP 500', 'simulated', NOW() - INTERVAL '42 minutes')`,
      [inv.id, config.defaultAlertEmail]
    );
  }

  console.log(`Seeded ${createdIds.length} monitors, ${createdIds.length * points} check results, incidents, and alert rules.`);
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
