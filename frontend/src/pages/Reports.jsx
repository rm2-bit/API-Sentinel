import { useEffect, useState } from 'react';
import { Download, FileText, Trash2, Printer } from 'lucide-react';
import { api, formatDuration } from '../api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export function Reports({ reports, onGenerate, onDelete }) {
  const [title, setTitle] = useState('');
  const [periodHours, setPeriodHours] = useState(24);
  const [generating, setGenerating] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);

  useEffect(() => {
    if (!selectedId && reports.length > 0) {
      setSelectedId(reports[0].id);
    }
  }, [reports, selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    api
      .getReport(selectedId)
      .then((res) => setDetail(res.report))
      .catch(() => setDetail(null));
  }, [selectedId]);

  async function handleGenerate(e) {
    e.preventDefault();
    setGenerating(true);
    try {
      const created = await onGenerate({
        title: title.trim() || undefined,
        period_hours: Number(periodHours),
      });
      setTitle('');
      if (created?.id) setSelectedId(created.id);
    } finally {
      setGenerating(false);
    }
  }

  return (
    <>
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Generate Uptime Report</h3>
            <p className="card-subtitle">
              Create an SLA snapshot with uptime %, latency percentiles, and downtime totals.
            </p>
          </div>
        </div>

        <form onSubmit={handleGenerate} style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="form-field" style={{ flex: '1 1 260px' }}>
            <label>Report Title (optional)</label>
            <input
              className="input"
              placeholder="Weekly Production SLA Report"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="form-field" style={{ width: 170 }}>
            <label>Reporting Window</label>
            <select
              className="select"
              value={periodHours}
              onChange={(e) => setPeriodHours(e.target.value)}
            >
              <option value={6}>Last 6 hours</option>
              <option value={24}>Last 24 hours</option>
              <option value={168}>Last 7 days</option>
              <option value={720}>Last 30 days</option>
            </select>
          </div>

          <button className="btn btn-primary" type="submit" disabled={generating}>
            <FileText size={14} /> {generating ? 'Generating…' : 'Generate Snapshot'}
          </button>
        </form>
      </div>

      <div className="grid-2-1">
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">{detail ? detail.title : 'Report Preview'}</h3>
              {detail && (
                <p className="card-subtitle">
                  {new Date(detail.range_start).toLocaleString()} → {new Date(detail.range_end).toLocaleString()}
                </p>
              )}
            </div>

            {detail && (
              <div style={{ display: 'flex', gap: 6 }}>
                <a className="btn btn-sm" href={api.reportExportUrl(detail.id, 'csv')}>
                  <Download size={13} /> CSV
                </a>
                <a className="btn btn-sm" href={api.reportExportUrl(detail.id, 'json')}>
                  <Download size={13} /> JSON
                </a>
                <a
                  className="btn btn-sm"
                  href={api.reportExportUrl(detail.id, 'html')}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Printer size={13} /> Print HTML
                </a>
              </div>
            )}
          </div>

          {!detail ? (
            <div className="empty-state">
              Generate a report snapshot above or select one from the right panel to inspect SLA details.
            </div>
          ) : (
            <>
              <div className="kpi-grid" style={{ marginBottom: 16 }}>
                <div className="kpi-card">
                  <span className="muted" style={{ fontSize: 12 }}>Overall Uptime</span>
                  <span className="kpi-value" style={{ fontSize: 22, color: detail.summary.slaMet ? '#34d399' : '#fbbf24' }}>
                    {detail.summary.overallUptimePct == null ? 'No data' : `${detail.summary.overallUptimePct}%`}
                  </span>
                </div>
                <div className="kpi-card">
                  <span className="muted" style={{ fontSize: 12 }}>Checks Run</span>
                  <span className="kpi-value" style={{ fontSize: 22 }}>{detail.summary.totalChecks}</span>
                </div>
                <div className="kpi-card">
                  <span className="muted" style={{ fontSize: 12 }}>Avg Latency</span>
                  <span className="kpi-value" style={{ fontSize: 22 }}>{detail.summary.avgLatencyMs} ms</span>
                </div>
                <div className="kpi-card">
                  <span className="muted" style={{ fontSize: 12 }}>Downtime</span>
                  <span className="kpi-value" style={{ fontSize: 22 }}>
                    {formatDuration(detail.summary.totalDowntimeSeconds)}
                  </span>
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Endpoint</th>
                      <th>Uptime</th>
                      <th>Checks</th>
                      <th>Failed</th>
                      <th>Slow</th>
                      <th>Avg</th>
                      <th>P95</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detail.monitors_data || []).map((m) => (
                      <tr key={m.id}>
                        <td>
                          <div style={{ fontWeight: 500 }}>{m.name}</div>
                          <div className="mono muted" style={{ fontSize: 11 }}>{m.method}</div>
                        </td>
                        <td className="mono" style={{ color: m.uptime_pct == null ? '#64748b' : m.uptime_pct >= 99.9 ? '#34d399' : m.uptime_pct >= 95 ? '#fbbf24' : '#f87171' }}>
                          {m.uptime_pct == null ? 'No data' : `${m.uptime_pct}%`}
                        </td>
                        <td className="mono">{m.total_checks}</td>
                        <td className="mono" style={{ color: m.failed_checks > 0 ? '#f87171' : '#64748b' }}>
                          {m.failed_checks}
                        </td>
                        <td className="mono" style={{ color: m.slow_checks > 0 ? '#fbbf24' : '#64748b' }}>
                          {m.slow_checks}
                        </td>
                        <td className="mono">{m.avg_latency_ms}ms</td>
                        <td className="mono">{m.p95_latency_ms}ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Saved Snapshots ({reports.length})</h3>
          </div>

          <div className="feed-list">
            {reports.map((r) => (
              <div
                key={r.id}
                className="feed-item"
                style={{
                  cursor: 'pointer',
                  borderColor: selectedId === r.id ? 'rgba(56, 189, 248, 0.5)' : undefined,
                }}
                onClick={() => setSelectedId(r.id)}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {r.title}
                  </div>
                  <div className="muted" style={{ fontSize: 11, display: 'flex', gap: 8, alignItems: 'center', marginTop: 3 }}>
                    <StatusBadge
                      status={r.summary?.slaMet ? 'up' : 'degraded'}
                      label={r.summary?.overallUptimePct == null ? 'No data' : `${r.summary.overallUptimePct}%`}
                    />
                    <span>{r.period_hours}h</span>
                  </div>
                </div>
                <button
                  className="btn btn-icon"
                  style={{ color: '#f87171' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(r.id);
                    if (selectedId === r.id) setSelectedId(null);
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            {!reports.length && <div className="empty-state">No snapshots generated yet.</div>}
          </div>
        </div>
      </div>
    </>
  );
}
