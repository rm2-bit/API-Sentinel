import nodemailer from 'nodemailer';
import { query } from '../db.js';
import { checkAndSetCooldown, publishEvent } from '../redis.js';
import { config } from '../config.js';
import { logger } from '../logger.js';

let transporter = null;

function isSmtpConfigured() {
  return Boolean(config.smtp.host && config.smtp.port);
}

function getTransporter() {
  if (!isSmtpConfigured()) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: config.smtp.user
        ? { user: config.smtp.user, pass: config.smtp.pass }
        : undefined,
    });
  }
  return transporter;
}

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildEmailContent({ eventType, monitor, incident, check }) {
  const palette = {
    down: { badge: '#EF4444', label: 'ENDPOINT DOWN', title: `Outage detected on ${monitor.name}` },
    degraded: { badge: '#F59E0B', label: 'SLOW / DEGRADED', title: `Latency spike on ${monitor.name}` },
    recovery: { badge: '#10B981', label: 'RECOVERED', title: `${monitor.name} is back online` },
    test: { badge: '#3B82F6', label: 'TEST ALERT', title: 'API Sentinel email verification' },
  };
  const meta = palette[eventType] || palette.test;
  const subject = `[API Sentinel] ${meta.label}: ${monitor.name}`;

  const lines = [
    `${meta.title}`,
    `Endpoint: ${monitor.method || 'GET'} ${monitor.url}`,
    check?.status_code ? `HTTP Status: ${check.status_code}` : null,
    check?.latency_ms != null ? `Latency: ${check.latency_ms} ms` : null,
    incident?.cause ? `Cause: ${incident.cause}` : null,
    incident?.duration_seconds ? `Downtime Duration: ${incident.duration_seconds}s` : null,
    `Time: ${new Date().toISOString()}`,
  ].filter(Boolean);

  const text = lines.join('\n');

  const html = `
  <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#0b1120; color:#e2e8f0; padding:24px;">
    <div style="max-width:560px; margin:0 auto; background:#111827; border:1px solid #1f2937; border-radius:12px; overflow:hidden;">
      <div style="padding:18px 24px; border-bottom:1px solid #1f2937;">
        <span style="display:inline-block; background:${meta.badge}; color:#fff; font-size:11px; font-weight:700; padding:4px 10px; border-radius:999px; letter-spacing:0.06em;">
          ${meta.label}
        </span>
        <h2 style="margin:12px 0 0; font-size:19px; color:#f8fafc;">${escapeHtml(meta.title)}</h2>
      </div>
      <div style="padding:20px 24px; font-size:14px; line-height:1.6;">
        <p style="margin:0 0 8px;"><strong>Endpoint:</strong> <code>${escapeHtml(monitor.method || 'GET')} ${escapeHtml(monitor.url)}</code></p>
        ${check?.status_code != null ? `<p style="margin:0 0 8px;"><strong>HTTP Status:</strong> ${escapeHtml(check.status_code)}</p>` : ''}
        ${check?.latency_ms != null ? `<p style="margin:0 0 8px;"><strong>Latency:</strong> ${escapeHtml(check.latency_ms)} ms</p>` : ''}
        ${incident?.cause ? `<p style="margin:0 0 8px;"><strong>Cause:</strong> ${escapeHtml(incident.cause)}</p>` : ''}
        ${incident?.duration_seconds ? `<p style="margin:0 0 8px;"><strong>Incident Duration:</strong> ${escapeHtml(incident.duration_seconds)}s</p>` : ''}
        <p style="margin:12px 0 0; font-size:12px; color:#94a3b8;">Detected at ${new Date().toUTCString()} by API Sentinel</p>
      </div>
    </div>
  </div>`;

  return { subject, text, html };
}

export async function sendEmailAlert({
  recipient,
  eventType,
  monitor,
  incident = null,
  check = null,
  ruleId = null,
}) {
  const { subject, text, html } = buildEmailContent({ eventType, monitor, incident, check });
  let deliveryStatus = 'simulated';
  let errorMessage = null;

  const mailer = getTransporter();
  if (mailer) {
    try {
      await mailer.sendMail({
        from: config.smtp.from,
        to: recipient,
        subject,
        text,
        html,
      });
      deliveryStatus = 'sent';
    } catch (err) {
      deliveryStatus = 'failed';
      errorMessage = err.message;
      logger.error('SMTP email delivery failed', { recipient, error: err.message });
    }
  } else {
    logger.info('Simulated email alert (SMTP not configured)', { recipient, subject });
  }

  const { rows } = await query(
    `INSERT INTO alert_logs
       (monitor_id, incident_id, rule_id, event_type, recipient, subject, body_preview, delivery_status, error_message)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [
      monitor?.id || null,
      incident?.id || null,
      ruleId,
      eventType,
      recipient,
      subject,
      text.slice(0, 1000),
      deliveryStatus,
      errorMessage,
    ]
  );

  const log = rows[0];
  await publishEvent({ type: 'alert.sent', alert: log });
  return log;
}

export async function dispatchAlertsForEvent({ eventType, monitor, incident, check }) {
  // Fetch matching alert rules (global or monitor-specific)
  const { rows: rules } = await query(
    `SELECT * FROM alert_rules
     WHERE enabled = TRUE
       AND trigger_type = $1
       AND (monitor_id IS NULL OR monitor_id = $2)`,
    [eventType, monitor.id]
  );

  const deliveries = [];

  for (const rule of rules) {
    // Recovery alerts always bypass cooldown so users know things are healthy again
    if (eventType !== 'recovery') {
      const cooldownKey = `alert:cooldown:${rule.id}:${monitor.id}:${eventType}`;
      const allowed = await checkAndSetCooldown(cooldownKey, rule.cooldown_minutes * 60);
      if (!allowed) continue;
    }

    const log = await sendEmailAlert({
      recipient: rule.recipient_email,
      eventType,
      monitor,
      incident,
      check,
      ruleId: rule.id,
    });
    deliveries.push(log);
  }

  // Fallback to monitor-level alert_email if no explicit rules matched that recipient
  if (monitor.alert_email && !rules.some((r) => r.recipient_email === monitor.alert_email)) {
    const allowed =
      eventType === 'recovery' ||
      (await checkAndSetCooldown(`alert:cooldown:monitor:${monitor.id}:${eventType}`, 15 * 60));

    if (allowed) {
      const log = await sendEmailAlert({
        recipient: monitor.alert_email,
        eventType,
        monitor,
        incident,
        check,
      });
      deliveries.push(log);
    }
  }

  return deliveries;
}
