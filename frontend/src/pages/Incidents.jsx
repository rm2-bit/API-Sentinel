import { Check, Eye } from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { formatDuration, formatRelativeTime } from '../api.js';

export function Incidents({
  incidents,
  statusFilter,
  onFilterChange,
  onAcknowledge,
  onResolve,
  onSelectMonitor,
}) {
  return (
    <div className="card">
      <div className="toolbar" style={{ marginBottom: 16 }}>
        <div>
          <h3 className="card-title" style={{ fontSize: 15 }}>
            Incident Timeline
          </h3>
          <p className="card-subtitle">
            Automatic outage &amp; slow-endpoint incidents opened when failure thresholds are crossed.
          </p>
        </div>

        <select
          className="select"
          value={statusFilter}
          onChange={(e) => onFilterChange(e.target.value)}
        >
          <option value="">All statuses</option>
          <option value="open">Open</option>
          <option value="acknowledged">Acknowledged</option>
          <option value="resolved">Resolved</option>
        </select>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Endpoint</th>
              <th>Severity</th>
              <th>Status</th>
              <th>Cause</th>
              <th>Started</th>
              <th>Duration</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {incidents.map((inc) => (
              <tr key={inc.id}>
                <td>
                  <button
                    className="btn-icon"
                    style={{ border: 'none', padding: 0, textAlign: 'left', color: '#f1f5f9', fontWeight: 600, cursor: 'pointer', background: 'transparent' }}
                    onClick={() => onSelectMonitor(inc.monitor_id)}
                  >
                    {inc.monitor_name}
                  </button>
                  <div className="mono muted" style={{ fontSize: 11 }}>
                    {inc.monitor_method} · {inc.monitor_url}
                  </div>
                </td>
                <td>
                  <StatusBadge status={inc.severity} />
                </td>
                <td>
                  <StatusBadge status={inc.status} />
                </td>
                <td style={{ maxWidth: 280, fontSize: 12.5 }}>{inc.cause}</td>
                <td className="muted" style={{ fontSize: 12 }}>
                  {formatRelativeTime(inc.started_at)}
                </td>
                <td className="mono muted">
                  {inc.duration_seconds
                    ? formatDuration(inc.duration_seconds)
                    : inc.status !== 'resolved'
                      ? 'Ongoing'
                      : '—'}
                </td>
                <td>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                    {inc.status === 'open' && (
                      <button className="btn btn-sm" onClick={() => onAcknowledge(inc.id)}>
                        <Eye size={13} /> Ack
                      </button>
                    )}
                    {inc.status !== 'resolved' && (
                      <button className="btn btn-sm btn-primary" onClick={() => onResolve(inc.id)}>
                        <Check size={13} /> Resolve
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {!incidents.length && (
              <tr>
                <td colSpan={7} className="empty-state">
                  All clear — no incidents match the selected filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
