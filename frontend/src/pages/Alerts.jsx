import { useState } from 'react';
import { Mail, Plus, Send, Trash2, ToggleLeft, ToggleRight } from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { formatRelativeTime } from '../api.js';

export function Alerts({
  smtpConfig,
  rules,
  logs,
  monitors,
  onCreateRule,
  onToggleRule,
  onDeleteRule,
  onSendTest,
}) {
  const [testEmail, setTestEmail] = useState('oncall@apisentinel.local');
  const [sendingTest, setSendingTest] = useState(false);

  const [form, setForm] = useState({
    name: '',
    monitor_id: '',
    trigger_type: 'down',
    recipient_email: 'oncall@apisentinel.local',
    cooldown_minutes: 15,
  });

  async function handleTest(e) {
    e.preventDefault();
    setSendingTest(true);
    try {
      await onSendTest(testEmail);
    } finally {
      setSendingTest(false);
    }
  }

  async function handleCreate(e) {
    e.preventDefault();
    await onCreateRule({
      ...form,
      monitor_id: form.monitor_id || null,
      cooldown_minutes: Number(form.cooldown_minutes),
    });
    setForm((prev) => ({ ...prev, name: '' }));
  }

  return (
    <>
      <div className={`banner ${smtpConfig?.smtpConfigured ? 'ok' : ''}`}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Mail size={16} />
          <span>
            {smtpConfig?.smtpConfigured
              ? `Live SMTP enabled (${smtpConfig.smtpHost}) · Sending from ${smtpConfig.from}`
              : 'SMTP credentials not set — alerts are safely logged in Preview mode. Set SMTP_HOST, SMTP_USER, and SMTP_PASS to deliver real emails.'}
          </span>
        </div>

        <form onSubmit={handleTest} style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            type="email"
            required
            style={{ width: 220 }}
            value={testEmail}
            onChange={(e) => setTestEmail(e.target.value)}
            placeholder="you@example.com"
          />
          <button className="btn btn-sm btn-primary" type="submit" disabled={sendingTest}>
            <Send size={13} /> {sendingTest ? 'Sending…' : 'Send Test Email'}
          </button>
        </form>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Create Alert Rule</h3>
              <p className="card-subtitle">Route email notifications with Redis-backed cooldown deduplication</p>
            </div>
          </div>

          <form onSubmit={handleCreate} className="form-grid">
            <div className="form-field full">
              <label>Rule Name</label>
              <input
                className="input"
                required
                placeholder="Checkout Outage Email"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>

            <div className="form-field">
              <label>Scope</label>
              <select
                className="select"
                value={form.monitor_id}
                onChange={(e) => setForm({ ...form, monitor_id: e.target.value })}
              >
                <option value="">All monitors (global)</option>
                {monitors.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label>Trigger Event</label>
              <select
                className="select"
                value={form.trigger_type}
                onChange={(e) => setForm({ ...form, trigger_type: e.target.value })}
              >
                <option value="down">Endpoint Down</option>
                <option value="degraded">Slow / Degraded</option>
                <option value="recovery">Recovery</option>
              </select>
            </div>

            <div className="form-field">
              <label>Recipient Email</label>
              <input
                className="input"
                type="email"
                required
                value={form.recipient_email}
                onChange={(e) => setForm({ ...form, recipient_email: e.target.value })}
              />
            </div>

            <div className="form-field">
              <label>Cooldown (minutes)</label>
              <input
                className="input"
                type="number"
                min={1}
                max={1440}
                value={form.cooldown_minutes}
                onChange={(e) => setForm({ ...form, cooldown_minutes: e.target.value })}
              />
            </div>

            <div className="form-field full" style={{ marginTop: 4 }}>
              <button className="btn btn-primary" type="submit">
                <Plus size={14} /> Add Alert Rule
              </button>
            </div>
          </form>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Active Alert Rules ({rules.length})</h3>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Rule</th>
                  <th>Trigger</th>
                  <th>Cooldown</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <div style={{ fontWeight: 500, opacity: r.enabled ? 1 : 0.5 }}>{r.name}</div>
                      <div className="muted" style={{ fontSize: 11.5 }}>
                        {r.monitor_name || 'All monitors'} → {r.recipient_email}
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={r.trigger_type === 'recovery' ? 'up' : r.trigger_type} label={r.trigger_type} />
                    </td>
                    <td className="mono muted">{r.cooldown_minutes}m</td>
                    <td>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 4 }}>
                        <button
                          className="btn btn-icon"
                          title={r.enabled ? 'Disable rule' : 'Enable rule'}
                          onClick={() => onToggleRule(r.id)}
                        >
                          {r.enabled ? (
                            <ToggleRight size={18} color="#10b981" />
                          ) : (
                            <ToggleLeft size={18} color="#64748b" />
                          )}
                        </button>
                        <button
                          className="btn btn-icon"
                          title="Delete rule"
                          style={{ color: '#f87171' }}
                          onClick={() => onDeleteRule(r.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!rules.length && (
                  <tr>
                    <td colSpan={4} className="empty-state">
                      No alert rules configured.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Email Delivery Log</h3>
            <p className="card-subtitle">Recent alert notifications dispatched or previewed</p>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Sent</th>
                <th>Status</th>
                <th>Event</th>
                <th>Recipient</th>
                <th>Subject</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="muted" style={{ fontSize: 12 }}>
                    {formatRelativeTime(l.sent_at)}
                  </td>
                  <td>
                    <StatusBadge status={l.delivery_status} />
                  </td>
                  <td className="mono">{l.event_type}</td>
                  <td className="mono muted">{l.recipient}</td>
                  <td style={{ fontSize: 12.5 }}>{l.subject}</td>
                </tr>
              ))}
              {!logs.length && (
                <tr>
                  <td colSpan={5} className="empty-state">
                    No alerts sent yet. Try clicking “Send Test Email” above.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
