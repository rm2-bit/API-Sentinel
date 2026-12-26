import { useEffect, useState, useCallback } from 'react';
import { ArrowLeft, RefreshCw, Activity, Clock, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { api, formatDuration, formatRelativeTime } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { StatCard } from '../components/StatCard.jsx';
import { LatencyChart } from '../components/LatencyChart.jsx';
import { UptimeBars } from '../components/UptimeBars.jsx';

export function MonitorDetail({ monitorId, hours, onBack, onRunNow }) {
  const [monitor, setMonitor] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [checks, setChecks] = useState([]);
  const [checking, setChecking] = useState(false);

  const load = useCallback(async () => {
    const [mRes, metRes, cRes] = await Promise.all([
      api.getMonitor(monitorId),
      api.getMonitorMetrics(monitorId, hours),
      api.getMonitorChecks(monitorId, 30),
    ]);
    setMonitor(mRes.monitor);
    setMetrics(metRes);
    setChecks(cRes.checks);
  }, [monitorId, hours]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  async function handleRun() {
    setChecking(true);
    try {
      await onRunNow(monitorId);
      await load();
    } finally {
      setChecking(false);
    }
  }

  if (!monitor || !metrics) {
    return <div className="empty-state">Loading monitor telemetry…</div>;
  }

  const { stats, timeSeries, heartbeats, incidents } = metrics;

  return (
    <>
      <div className="toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <button className="btn btn-sm" onClick={onBack}>
            <ArrowLeft size={14} /> Back
          </button>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="method-tag">{monitor.method}</span>
              <h2 style={{ margin: 0, fontSize: 19 }}>{monitor.name}</h2>
              <StatusBadge status={monitor.status} />
            </div>
            <div className="mono muted" style={{ marginTop: 4 }}>
              {monitor.url} · every {monitor.interval_seconds}s · slow &gt; {monitor.slow_threshold_ms}ms
            </div>
          </div>
        </div>
        <button className="btn btn-primary btn-sm" onClick={handleRun} disabled={checking}>
          <RefreshCw size={14} /> {checking ? 'Probing…' : 'Probe Now'}
        </button>
      </div>

      <div className="kpi-grid">
        <StatCard
          label={`Uptime (${hours}h)`}
          value={`${stats.uptimePct}%`}
          foot={`${stats.healthy_checks} passed · ${stats.failed_checks} failed`}
          icon={CheckCircle2}
          valueColor={stats.uptimePct >= 99 ? '#34d399' : stats.uptimePct >= 95 ? '#fbbf24' : '#f87171'}
        />
        <StatCard
          label="Avg Latency"
          value={`${stats.avg_latency_ms} ms`}
          foot={`Min ${stats.min_latency_ms}ms · Max ${stats.max_latency_ms}ms`}
          icon={Activity}
        />
        <StatCard
          label="P95 / P99 Latency"
          value={`${stats.p95_latency_ms} ms`}
          foot={`P50 ${stats.p50_latency_ms}ms · P99 ${stats.p99_latency_ms}ms`}
          icon={Clock}
          valueColor={stats.p95_latency_ms > monitor.slow_threshold_ms ? '#fbbf24' : '#38bdf8'}
        />
        <StatCard
          label="Slow Responses"
          value={stats.slow_checks}
          foot={`Threshold: ${monitor.slow_threshold_ms}ms`}
          icon={AlertTriangle}
          valueColor={stats.slow_checks > 0 ? '#fbbf24' : '#94a3b8'}
        />
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Recent Heartbeat Strip</h3>
            <p className="card-subtitle">Last {heartbeats.length} probes (hover each bar for details)</p>
          </div>
        </div>
        <UptimeBars heartbeats={heartbeats} slots={40} />
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Latency History</h3>
            <p className="card-subtitle">Avg &amp; P95 response time relative to slow threshold</p>
          </div>
        </div>
        <LatencyChart data={timeSeries} thresholdMs={monitor.slow_threshold_ms} height={280} />
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Recent Check Logs</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Status</th>
                  <th>Code</th>
                  <th>Latency</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {checks.slice(0, 15).map((c) => (
                  <tr key={c.id}>
                    <td className="muted" style={{ fontSize: 12 }}>
                      {formatRelativeTime(c.checked_at)}
                    </td>
                    <td>
                      <StatusBadge status={c.status} />
                    </td>
                    <td className="mono">{c.status_code ?? 'ERR'}</td>
                    <td className="mono" style={{ color: c.is_slow ? '#fbbf24' : undefined }}>
                      {c.latency_ms} ms
                    </td>
                    <td className="muted" style={{ fontSize: 12 }}>
                      {c.error_message || `${c.response_size_bytes} B`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Monitor Incidents</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Status</th>
                  <th>Cause</th>
                  <th>Duration</th>
                </tr>
              </thead>
              <tbody>
                {incidents.map((inc) => (
                  <tr key={inc.id}>
                    <td>
                      <StatusBadge status={inc.severity} />
                    </td>
                    <td>
                      <StatusBadge status={inc.status} />
                    </td>
                    <td style={{ fontSize: 12.5 }}>{inc.cause}</td>
                    <td className="mono muted">{formatDuration(inc.duration_seconds)}</td>
                  </tr>
                ))}
                {!incidents.length && (
                  <tr>
                    <td colSpan={4} className="empty-state">
                      No incidents recorded for this monitor.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
