import { query } from '../db.js';
import { publishEvent } from '../redis.js';
import { dispatchAlertsForEvent } from './alertService.js';

async function openIncident({ monitor, check, severity, fallbackCause }) {
  const { rows } = await query(
    `INSERT INTO incidents (monitor_id, severity, status, cause, started_at, last_error)
     VALUES ($1, $2, 'open', $3, $4, $5)
     RETURNING *`,
    [monitor.id, severity, check.error_message || fallbackCause, check.checked_at, check.error_message]
  );
  const incident = rows[0];
  await publishEvent({ type: 'incident.opened', monitorName: monitor.name, incident });
  const eventType = severity === 'critical' ? 'down' : 'degraded';
  await dispatchAlertsForEvent({ eventType, monitor, incident, check });
  return incident;
}

async function closeIncident({ monitor, check, incident, notify }) {
  const durationSeconds = Math.max(
    1,
    Math.round((new Date(check.checked_at) - new Date(incident.started_at)) / 1000)
  );
  const { rows } = await query(
    `UPDATE incidents
     SET status = 'resolved', resolved_at = $1, duration_seconds = $2
     WHERE id = $3
     RETURNING *`,
    [check.checked_at, durationSeconds, incident.id]
  );
  const resolved = rows[0];
  await publishEvent({ type: 'incident.resolved', monitorName: monitor.name, incident: resolved });
  if (notify) {
    await dispatchAlertsForEvent({ eventType: 'recovery', monitor, incident: resolved, check });
  }
  return resolved;
}

export async function handleStateTransition({ monitor, nextStatus, check }) {
  const { rows } = await query(
    `SELECT * FROM incidents
     WHERE monitor_id = $1 AND status IN ('open', 'acknowledged')
     ORDER BY started_at DESC
     LIMIT 1`,
    [monitor.id]
  );
  const active = rows[0] || null;
  const slow = check.status === 'degraded';

  if (nextStatus === 'down') {
    // Still inside the recovery threshold: the check passed, so nothing new to record.
    if (check.status !== 'down') return active;
    if (active?.severity === 'critical') {
      await query(`UPDATE incidents SET last_error = $1 WHERE id = $2`, [check.error_message, active.id]);
      return active;
    }
    // Close any slowness warning so downtime is counted from the start of the outage.
    if (active) await closeIncident({ monitor, check, incident: active, notify: false });
    return openIncident({ monitor, check, severity: 'critical', fallbackCause: 'Endpoint unreachable' });
  }

  if (nextStatus === 'degraded' && slow) {
    if (active?.severity === 'warning') return active;
    if (active) await closeIncident({ monitor, check, incident: active, notify: true });
    return openIncident({
      monitor,
      check,
      severity: 'warning',
      fallbackCause: `Latency exceeded ${monitor.slow_threshold_ms}ms threshold`,
    });
  }

  if (nextStatus === 'up' && active) {
    return closeIncident({ monitor, check, incident: active, notify: true });
  }

  return active;
}

export async function acknowledgeIncident(id) {
  const { rows } = await query(
    `UPDATE incidents
     SET status = 'acknowledged',
         acknowledged_at = COALESCE(acknowledged_at, NOW())
     WHERE id = $1 AND status = 'open'
     RETURNING *`,
    [id]
  );
  if (rows[0]) {
    await publishEvent({ type: 'incident.acknowledged', incident: rows[0] });
  }
  return rows[0] || null;
}

export async function resolveIncident(id) {
  const { rows: existing } = await query(`SELECT * FROM incidents WHERE id = $1`, [id]);
  if (!existing[0]) return null;
  if (existing[0].status === 'resolved') return existing[0];

  const durationSeconds = Math.max(
    1,
    Math.round((Date.now() - new Date(existing[0].started_at).getTime()) / 1000)
  );
  const { rows } = await query(
    `UPDATE incidents
     SET status = 'resolved',
         resolved_at = NOW(),
         duration_seconds = $1
     WHERE id = $2
     RETURNING *`,
    [durationSeconds, id]
  );
  if (rows[0]) {
    await publishEvent({ type: 'incident.resolved', incident: rows[0] });
  }
  return rows[0] || null;
}
