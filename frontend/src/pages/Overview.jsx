import { Activity, AlertTriangle, CheckCircle2, Gauge } from 'lucide-react';
import { StatCard } from '../components/StatCard.jsx';
import { LatencyChart } from '../components/LatencyChart.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { formatRelativeTime } from '../api.js';

export function Overview({ data, liveChecks, onSelectMonitor }) {
  if (!data) {
    return <div className="empty-state">Loading telemetry overview…</div>;
  }

  const { monitors, metrics, incidents, timeSeries, problemEndpoints } = data;
  const total = Math.max(monitors.total || 0, 1);
  const pct = (n) => `${(((n || 0) / total) * 100).toFixed(1)}%`;

  const feed = liveChecks.length ? liveChecks : data.recentChecks || [];

  return (
    <>
      <div className="kpi-grid">
        <StatCard
          label={`Uptime (${data.periodHours}h)`}
          value={`${metrics.uptimePct}%`}
          foot={`${metrics.healthyChecks} / ${metrics.totalChecks} checks passing`}
          icon={CheckCircle2}
          valueColor={metrics.uptimePct >= 99 ? '#34d399' : metrics.uptimePct >= 95 ? '#fbbf24' : '#f87171'}
        />
        <StatCard
          label="Monitors Healthy"
          value={`${monitors.up}/${monitors.total}`}
          foot={`${monitors.degraded} slow · ${monitors.down} down · ${monitors.paused} paused`}
          icon={Activity}
        />
        <StatCard
          label="P95 Latency"
          value={`${metrics.p95LatencyMs} ms`}
          foot={`Avg ${metrics.avgLatencyMs}ms · P50 ${metrics.p50LatencyMs}ms · P99 ${metrics.p99LatencyMs}ms`}
          icon={Gauge}
          valueColor={metrics.p95LatencyMs > 800 ? '#fbbf24' : '#38bdf8'}
        />
        <StatCard
          label="Open Incidents"
          value={incidents.open_incidents}
          foot={`${incidents.critical_incidents} critical · ${incidents.warning_incidents} warning`}
          icon={AlertTriangle}
          valueColor={incidents.critical_incidents > 0 ? '#f87171' : incidents.warning_incidents > 0 ? '#fbbf24' : '#34d399'}
        />
      </div>

      <div className="grid-2-1">
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Response Time Trend</h3>
              <p className="card-subtitle">Average and P95 latency across all monitored endpoints</p>
            </div>
            <div style={{ display: 'flex', gap: 14, fontSize: 12, color: '#94a3b8' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span className="dot" style={{ background: '#38bdf8' }} /> Avg
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span className="dot" style={{ background: '#f59e0b' }} /> P95
              </span>
            </div>
          </div>
          <LatencyChart data={timeSeries} />
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Endpoint Distribution</h3>
              <p className="card-subtitle">Current fleet health snapshot</p>
            </div>
          </div>

          <div className="dist-bar">
            <div style={{ width: pct(monitors.up), background: '#10b981' }} />
            <div style={{ width: pct(monitors.degraded), background: '#f59e0b' }} />
            <div style={{ width: pct(monitors.down), background: '#ef4444' }} />
            <div style={{ width: pct(monitors.paused + monitors.pending), background: '#475569' }} />
          </div>

          <div className="dist-legend">
            {[
              { label: 'Healthy', count: monitors.up, color: '#10b981' },
              { label: 'Slow / Degraded', count: monitors.degraded, color: '#f59e0b' },
              { label: 'Down / Failing', count: monitors.down, color: '#ef4444' },
              { label: 'Paused / Pending', count: monitors.paused + monitors.pending, color: '#64748b' },
            ].map((row) => (
              <div className="dist-row" key={row.label}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#cbd5e1' }}>
                  <span className="dot" style={{ background: row.color }} />
                  {row.label}
                </span>
                <span className="mono">{row.count}</span>
              </div>
            ))}
          </div>

          <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid #1e293b', display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
            <span className="muted">Slow checks detected</span>
            <span className="mono" style={{ color: '#fbbf24' }}>{metrics.slowChecks}</span>
          </div>
          <div style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
            <span className="muted">Failed checks</span>
            <span className="mono" style={{ color: metrics.failedChecks ? '#f87171' : '#94a3b8' }}>
              {metrics.failedChecks}
            </span>
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Slow &amp; Failing Endpoints</h3>
              <p className="card-subtitle">Ranked by failures, slow responses, and P95 latency</p>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Endpoint</th>
                  <th>Status</th>
                  <th>Uptime</th>
                  <th>Fail</th>
                  <th>P95</th>
                </tr>
              </thead>
              <tbody>
                {problemEndpoints.map((ep) => (
                  <tr
                    key={ep.id}
                    className="clickable"
                    onClick={() => onSelectMonitor(ep.id)}
                  >
                    <td>
                      <div style={{ fontWeight: 500 }}>{ep.name}</div>
                      <div className="mono muted" style={{ fontSize: 11 }}>
                        {ep.method} · {ep.slow_threshold_ms}ms limit
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={ep.status} />
                    </td>
                    <td className="mono">{ep.uptime_pct}%</td>
                    <td className="mono" style={{ color: ep.failures > 0 ? '#f87171' : '#64748b' }}>
                      {ep.failures}
                    </td>
                    <td className="mono" style={{ color: ep.p95_latency_ms > ep.slow_threshold_ms ? '#fbbf24' : '#e2e8f0' }}>
                      {ep.p95_latency_ms} ms
                    </td>
                  </tr>
                ))}
                {!problemEndpoints.length && (
                  <tr>
                    <td colSpan={5} className="empty-state">
                      No endpoints configured yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Live Probe Stream</h3>
              <p className="card-subtitle">Real-time check events pushed over Redis Pub/Sub → SSE</p>
            </div>
          </div>

          <div className="feed-list">
            {feed.slice(0, 12).map((item, idx) => (
              <div
                className="feed-item"
                key={item.id || `${item.monitor_id}-${item.checked_at}-${idx}`}
                onClick={() => item.monitor_id && onSelectMonitor(item.monitor_id)}
                style={{ cursor: item.monitor_id ? 'pointer' : 'default' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <span
                    className={`dot ${item.status === 'up' ? 'ok' : item.status === 'down' ? 'err' : ''}`}
                    style={item.status === 'degraded' ? { background: '#f59e0b' } : undefined}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {item.monitor_name || 'Endpoint'}
                    </div>
                    <div className="muted" style={{ fontSize: 11 }}>
                      {item.error_message || `HTTP ${item.status_code ?? 'ERR'}`}
                    </div>
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div className="mono" style={{ color: item.is_slow ? '#fbbf24' : item.status === 'down' ? '#f87171' : '#e2e8f0' }}>
                    {item.latency_ms} ms
                  </div>
                  <div className="muted" style={{ fontSize: 11 }}>
                    {formatRelativeTime(item.checked_at)}
                  </div>
                </div>
              </div>
            ))}
            {!feed.length && <div className="empty-state">No probe checks recorded yet.</div>}
          </div>
        </div>
      </div>
    </>
  );
}
