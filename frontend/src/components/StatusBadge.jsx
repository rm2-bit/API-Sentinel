const LABELS = {
  up: 'Healthy',
  degraded: 'Slow',
  down: 'Down',
  paused: 'Paused',
  pending: 'Pending',
  open: 'Open',
  acknowledged: 'Ack',
  resolved: 'Resolved',
  critical: 'Critical',
  warning: 'Warning',
  sent: 'Sent',
  simulated: 'Preview',
  failed: 'Failed',
};

const TONES = {
  up: 'badge-up',
  resolved: 'badge-up',
  sent: 'badge-up',
  degraded: 'badge-degraded',
  warning: 'badge-degraded',
  acknowledged: 'badge-degraded',
  down: 'badge-down',
  critical: 'badge-down',
  open: 'badge-down',
  failed: 'badge-down',
  paused: 'badge-paused',
  pending: 'badge-pending',
  simulated: 'badge-info',
};

export function StatusBadge({ status, label }) {
  const key = String(status || 'pending').toLowerCase();
  const tone = TONES[key] || 'badge-pending';
  return <span className={`badge ${tone}`}>{label || LABELS[key] || key}</span>;
}
