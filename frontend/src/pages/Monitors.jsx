import { useState } from 'react';
import {
  Play,
  Pause,
  Plus,
  Search,
  RefreshCw,
  Pencil,
  Trash2,
} from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { UptimeBars } from '../components/UptimeBars.jsx';
import { formatRelativeTime } from '../api.js';

export function Monitors({
  monitors,
  search,
  statusFilter,
  onSearchChange,
  onStatusFilterChange,
  onAdd,
  onEdit,
  onDelete,
  onToggle,
  onRunNow,
  onSelect,
}) {
  const [runningId, setRunningId] = useState(null);

  async function handleRun(e, id) {
    e.stopPropagation();
    setRunningId(id);
    try {
      await onRunNow(id);
    } finally {
      setRunningId(null);
    }
  }

  return (
    <div className="card">
      <div className="toolbar" style={{ marginBottom: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative' }}>
            <Search
              size={14}
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#64748b' }}
            />
            <input
              className="input"
              style={{ paddingLeft: 32, width: 240 }}
              placeholder="Search name or URL…"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
            />
          </div>
          <select
            className="select"
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="up">Healthy</option>
            <option value="degraded">Slow</option>
            <option value="down">Down</option>
            <option value="paused">Paused</option>
          </select>
        </div>

        <button className="btn btn-primary" onClick={onAdd}>
          <Plus size={15} /> Add Monitor
        </button>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Endpoint</th>
              <th>Status</th>
              <th>Recent Heartbeats</th>
              <th>Uptime 24h</th>
              <th>Latency</th>
              <th>Checked</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {monitors.map((m) => (
              <tr key={m.id} className="clickable" onClick={() => onSelect(m.id)}>
                <td style={{ minWidth: 230 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="method-tag">{m.method}</span>
                    <span style={{ fontWeight: 600 }}>{m.name}</span>
                  </div>
                  <div
                    className="mono muted"
                    style={{
                      fontSize: 11,
                      marginTop: 3,
                      maxWidth: 300,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {m.url}
                  </div>
                </td>
                <td>
                  <StatusBadge status={m.status} />
                </td>
                <td>
                  <UptimeBars heartbeats={m.heartbeats || []} slots={32} />
                </td>
                <td className="mono">{m.uptime_24h ?? 100}%</td>
                <td className="mono">
                  <span style={{ color: m.last_latency_ms > m.slow_threshold_ms ? '#fbbf24' : '#f1f5f9' }}>
                    {m.last_latency_ms != null ? `${m.last_latency_ms} ms` : '—'}
                  </span>
                  <div className="muted" style={{ fontSize: 11 }}>
                    avg {m.avg_latency_24h ?? 0}ms
                  </div>
                </td>
                <td className="muted" style={{ fontSize: 12 }}>
                  {formatRelativeTime(m.last_checked_at)}
                </td>
                <td onClick={(e) => e.stopPropagation()}>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 4 }}>
                    <button
                      className="btn btn-icon"
                      title="Run check now"
                      onClick={(e) => handleRun(e, m.id)}
                      disabled={runningId === m.id}
                    >
                      <RefreshCw size={14} className={runningId === m.id ? 'spin' : ''} />
                    </button>
                    <button
                      className="btn btn-icon"
                      title={m.is_active ? 'Pause monitor' : 'Resume monitor'}
                      onClick={() => onToggle(m.id)}
                    >
                      {m.is_active ? <Pause size={14} /> : <Play size={14} />}
                    </button>
                    <button className="btn btn-icon" title="Edit monitor" onClick={() => onEdit(m)}>
                      <Pencil size={14} />
                    </button>
                    <button
                      className="btn btn-icon"
                      title="Delete monitor"
                      style={{ color: '#f87171' }}
                      onClick={() => onDelete(m)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {!monitors.length && (
              <tr>
                <td colSpan={7} className="empty-state">
                  No monitors match your filter. Click “Add Monitor” to start tracking an API.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
