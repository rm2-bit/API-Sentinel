const API_BASE = import.meta.env.VITE_API_URL || '';

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  if (res.status === 204) return null;

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      data?.details?.[0]?.message || data?.error || `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data;
}

export const api = {
  health: () => request('/api/health'),
  overview: (hours = 24) => request(`/api/analytics/overview?hours=${hours}`),

  listMonitors: ({ status = '', search = '' } = {}) => {
    const qs = new URLSearchParams();
    if (status) qs.set('status', status);
    if (search) qs.set('search', search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/monitors${suffix}`);
  },
  getMonitor: (id) => request(`/api/monitors/${id}`),
  getMonitorMetrics: (id, hours = 24) => request(`/api/monitors/${id}/metrics?hours=${hours}`),
  getMonitorChecks: (id, limit = 50) => request(`/api/monitors/${id}/checks?limit=${limit}`),
  createMonitor: (payload) => request('/api/monitors', { method: 'POST', body: JSON.stringify(payload) }),
  updateMonitor: (id, payload) => request(`/api/monitors/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  toggleMonitor: (id) => request(`/api/monitors/${id}/toggle`, { method: 'POST' }),
  runMonitorCheck: (id) => request(`/api/monitors/${id}/check`, { method: 'POST' }),
  deleteMonitor: (id) => request(`/api/monitors/${id}`, { method: 'DELETE' }),

  listIncidents: ({ status = '', severity = '' } = {}) => {
    const qs = new URLSearchParams();
    if (status) qs.set('status', status);
    if (severity) qs.set('severity', severity);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/incidents${suffix}`);
  },
  acknowledgeIncident: (id) => request(`/api/incidents/${id}/acknowledge`, { method: 'POST' }),
  resolveIncident: (id) => request(`/api/incidents/${id}/resolve`, { method: 'POST' }),

  alertConfig: () => request('/api/alerts/config'),
  listAlertRules: () => request('/api/alerts/rules'),
  createAlertRule: (payload) => request('/api/alerts/rules', { method: 'POST', body: JSON.stringify(payload) }),
  toggleAlertRule: (id) => request(`/api/alerts/rules/${id}/toggle`, { method: 'POST' }),
  deleteAlertRule: (id) => request(`/api/alerts/rules/${id}`, { method: 'DELETE' }),
  listAlertLogs: () => request('/api/alerts/logs'),
  sendTestAlert: (recipient_email) =>
    request('/api/alerts/test', { method: 'POST', body: JSON.stringify({ recipient_email }) }),

  listReports: () => request('/api/reports'),
  getReport: (id) => request(`/api/reports/${id}`),
  generateReport: (payload) => request('/api/reports/generate', { method: 'POST', body: JSON.stringify(payload) }),
  deleteReport: (id) => request(`/api/reports/${id}`, { method: 'DELETE' }),
  reportExportUrl: (id, format) => `${API_BASE}/api/reports/${id}/export?format=${format}`,
};

export function subscribeStream(onEvent, onStatusChange) {
  const es = new EventSource(`${API_BASE}/api/stream`);
  es.onopen = () => onStatusChange?.(true);
  es.onerror = () => onStatusChange?.(false);
  es.onmessage = (evt) => {
    try {
      const data = JSON.parse(evt.data);
      onEvent?.(data);
    } catch {
      // Ignore malformed SSE payload
    }
  };
  return () => es.close();
}

export function formatRelativeTime(iso) {
  if (!iso) return '—';
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

export function formatDuration(seconds) {
  if (seconds == null) return '—';
  if (seconds < 60) return `${seconds}s`;
  const min = Math.floor(seconds / 60);
  const rem = seconds % 60;
  if (min < 60) return rem ? `${min}m ${rem}s` : `${min}m`;
  const hr = Math.floor(min / 60);
  return `${hr}h ${min % 60}m`;
}
