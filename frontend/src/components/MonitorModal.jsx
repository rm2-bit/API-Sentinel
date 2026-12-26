import { useState } from 'react';
import { X } from 'lucide-react';

const DEFAULT_FORM = {
  name: '',
  url: '',
  method: 'GET',
  expected_status: 200,
  expected_keyword: '',
  interval_seconds: 60,
  timeout_ms: 10000,
  slow_threshold_ms: 800,
  failure_threshold: 2,
  recovery_threshold: 1,
  alert_email: '',
  tags: '',
  is_active: true,
};

export function MonitorModal({ initial = null, onClose, onSave }) {
  const [form, setForm] = useState(() =>
    initial
      ? {
          name: initial.name || '',
          url: initial.url || '',
          method: initial.method || 'GET',
          expected_status: initial.expected_status ?? 200,
          expected_keyword: initial.expected_keyword || '',
          interval_seconds: initial.interval_seconds ?? 60,
          timeout_ms: initial.timeout_ms ?? 10000,
          slow_threshold_ms: initial.slow_threshold_ms ?? 800,
          failure_threshold: initial.failure_threshold ?? 2,
          recovery_threshold: initial.recovery_threshold ?? 1,
          alert_email: initial.alert_email || '',
          tags: Array.isArray(initial.tags) ? initial.tags.join(', ') : '',
          is_active: initial.is_active ?? true,
        }
      : DEFAULT_FORM
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload = {
        ...form,
        expected_status: Number(form.expected_status),
        expected_keyword: form.expected_keyword.trim() || null,
        interval_seconds: Number(form.interval_seconds),
        timeout_ms: Number(form.timeout_ms),
        slow_threshold_ms: Number(form.slow_threshold_ms),
        failure_threshold: Number(form.failure_threshold),
        recovery_threshold: Number(form.recovery_threshold),
        alert_email: form.alert_email.trim() || null,
        tags: form.tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      };
      await onSave(payload);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3 className="card-title" style={{ fontSize: 16 }}>
              {initial ? 'Edit API Monitor' : 'Add API Monitor'}
            </h3>
            <p className="card-subtitle">
              Configure HTTP probe settings, latency thresholds, and alert routing.
            </p>
          </div>
          <button className="btn btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="form-field">
              <label>Monitor Name *</label>
              <input
                className="input"
                required
                placeholder="Payments API"
                value={form.name}
                onChange={(e) => update('name', e.target.value)}
              />
            </div>

            <div className="form-field">
              <label>HTTP Method</label>
              <select
                className="select"
                value={form.method}
                onChange={(e) => update('method', e.target.value)}
              >
                {['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field full">
              <label>Endpoint URL *</label>
              <input
                className="input mono"
                required
                type="url"
                placeholder="https://api.example.com/health"
                value={form.url}
                onChange={(e) => update('url', e.target.value)}
              />
            </div>

            <div className="form-field">
              <label>Expected Status Code</label>
              <input
                className="input"
                type="number"
                min={100}
                max={599}
                value={form.expected_status}
                onChange={(e) => update('expected_status', e.target.value)}
              />
            </div>

            <div className="form-field">
              <label>Expected Keyword (optional)</label>
              <input
                className="input mono"
                placeholder='"status":"ok"'
                value={form.expected_keyword}
                onChange={(e) => update('expected_keyword', e.target.value)}
              />
            </div>

            <div className="form-field">
              <label>Check Interval (seconds)</label>
              <input
                className="input"
                type="number"
                min={10}
                max={86400}
                value={form.interval_seconds}
                onChange={(e) => update('interval_seconds', e.target.value)}
              />
            </div>

            <div className="form-field">
              <label>Slow Threshold (ms)</label>
              <input
                className="input"
                type="number"
                min={50}
                max={60000}
                value={form.slow_threshold_ms}
                onChange={(e) => update('slow_threshold_ms', e.target.value)}
              />
            </div>

            <div className="form-field">
              <label>Timeout (ms)</label>
              <input
                className="input"
                type="number"
                min={500}
                max={60000}
                value={form.timeout_ms}
                onChange={(e) => update('timeout_ms', e.target.value)}
              />
            </div>

            <div className="form-field">
              <label>Failure Threshold (retries)</label>
              <input
                className="input"
                type="number"
                min={1}
                max={10}
                value={form.failure_threshold}
                onChange={(e) => update('failure_threshold', e.target.value)}
              />
            </div>

            <div className="form-field">
              <label>Alert Email (optional)</label>
              <input
                className="input"
                type="email"
                placeholder="oncall@company.com"
                value={form.alert_email}
                onChange={(e) => update('alert_email', e.target.value)}
              />
            </div>

            <div className="form-field">
              <label>Tags (comma-separated)</label>
              <input
                className="input"
                placeholder="core, billing"
                value={form.tags}
                onChange={(e) => update('tags', e.target.value)}
              />
            </div>
          </div>

          {error && (
            <div style={{ marginTop: 14, color: '#f87171', fontSize: 13 }}>{error}</div>
          )}

          <div className="modal-footer">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : initial ? 'Save Changes' : 'Create Monitor'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
