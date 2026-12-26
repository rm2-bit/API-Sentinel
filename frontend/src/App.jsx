import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Radio,
  AlertTriangle,
  Bell,
  FileBarChart2,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { api, subscribeStream } from './api.js';
import { Overview } from './pages/Overview.jsx';
import { Monitors } from './pages/Monitors.jsx';
import { MonitorDetail } from './pages/MonitorDetail.jsx';
import { Incidents } from './pages/Incidents.jsx';
import { Alerts } from './pages/Alerts.jsx';
import { Reports } from './pages/Reports.jsx';
import { MonitorModal } from './components/MonitorModal.jsx';

const NAV = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'monitors', label: 'Monitors', icon: Radio },
  { id: 'incidents', label: 'Incidents', icon: AlertTriangle },
  { id: 'alerts', label: 'Alerts', icon: Bell },
  { id: 'reports', label: 'Reports', icon: FileBarChart2 },
];

const TITLES = {
  overview: 'Analytics Overview',
  monitors: 'API Monitors',
  incidents: 'Incidents',
  alerts: 'Email Alerts & Rules',
  reports: 'Uptime Reports',
  detail: 'Monitor Telemetry',
};

export default function App() {
  const [page, setPage] = useState('overview');
  const [selectedMonitorId, setSelectedMonitorId] = useState(null);
  const [hours, setHours] = useState(24);

  const [streamConnected, setStreamConnected] = useState(false);
  const [health, setHealth] = useState(null);
  const [overview, setOverview] = useState(null);
  const [monitors, setMonitors] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [smtpConfig, setSmtpConfig] = useState(null);
  const [alertRules, setAlertRules] = useState([]);
  const [alertLogs, setAlertLogs] = useState([]);
  const [reports, setReports] = useState([]);
  const [liveChecks, setLiveChecks] = useState([]);

  const [monitorSearch, setMonitorSearch] = useState('');
  const [monitorStatusFilter, setMonitorStatusFilter] = useState('');
  const [incidentStatusFilter, setIncidentStatusFilter] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingMonitor, setEditingMonitor] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = 'info') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 3400);
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const [h, ov, mon, inc, cfg, rules, logs, rep] = await Promise.all([
        api.health().catch(() => null),
        api.overview(hours),
        api.listMonitors({ status: monitorStatusFilter, search: monitorSearch }),
        api.listIncidents({ status: incidentStatusFilter }),
        api.alertConfig(),
        api.listAlertRules(),
        api.listAlertLogs(),
        api.listReports(),
      ]);
      setHealth(h);
      setOverview(ov);
      setMonitors(mon.monitors);
      setIncidents(inc.incidents);
      setSmtpConfig(cfg);
      setAlertRules(rules.rules);
      setAlertLogs(logs.logs);
      setReports(rep.reports);
      setLiveChecks((prev) => (prev.length ? prev : ov.recentChecks || []));
    } catch (err) {
      showToast(err.message, 'error');
    }
  }, [hours, monitorSearch, monitorStatusFilter, incidentStatusFilter, showToast]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  // Keep one stream open and merge bursts of events into a single reload per second.
  const refreshRef = useRef(refreshAll);
  refreshRef.current = refreshAll;
  const refreshTimer = useRef(null);
  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) return;
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null;
      refreshRef.current();
    }, 1000);
  }, []);

  useEffect(() => {
    const onRejected = (e) => showToast(e.reason?.message || 'Request failed', 'error');
    window.addEventListener('unhandledrejection', onRejected);
    return () => window.removeEventListener('unhandledrejection', onRejected);
  }, [showToast]);

  useEffect(() => {
    const unsubscribe = subscribeStream(
      (evt) => {
        if (evt.type === 'check.completed') {
          const entry = {
            ...evt.check,
            monitor_name: evt.monitor?.name,
            method: evt.monitor?.method,
          };
          setLiveChecks((prev) => [entry, ...prev].slice(0, 20));
          scheduleRefresh();
        } else if (
          evt.type?.startsWith('incident.') ||
          evt.type?.startsWith('monitor.') ||
          evt.type === 'alert.sent'
        ) {
          scheduleRefresh();
        }
      },
      (connected) => setStreamConnected(connected)
    );
    return unsubscribe;
  }, [scheduleRefresh]);

  const openMonitorDetail = (id) => {
    setSelectedMonitorId(id);
    setPage('detail');
  };

  async function handleSaveMonitor(payload) {
    if (editingMonitor) {
      await api.updateMonitor(editingMonitor.id, payload);
      showToast(`Updated ${payload.name}`, 'success');
    } else {
      await api.createMonitor(payload);
      showToast(`Created monitor ${payload.name}`, 'success');
    }
    setEditingMonitor(null);
    await refreshAll();
  }

  async function handleDeleteMonitor(monitor) {
    if (!window.confirm(`Delete monitor "${monitor.name}" and its check history?`)) return;
    await api.deleteMonitor(monitor.id);
    showToast(`Deleted ${monitor.name}`, 'success');
    await refreshAll();
  }

  async function handleToggleMonitor(id) {
    const res = await api.toggleMonitor(id);
    showToast(res.monitor.is_active ? 'Monitor resumed' : 'Monitor paused', 'info');
    await refreshAll();
  }

  async function handleRunNow(id) {
    const res = await api.runMonitorCheck(id);
    showToast(
      `Checked ${res.monitor.name}: ${res.check.status.toUpperCase()} (${res.check.latency_ms}ms)`,
      res.check.status === 'down' ? 'error' : 'success'
    );
    await refreshAll();
  }

  const openIncidentCount = overview?.incidents?.open_incidents || 0;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <ShieldCheck size={19} />
          </div>
          <div>
            <div className="brand-name">API Sentinel</div>
            <div className="brand-sub">Monitoring &amp; Analytics</div>
          </div>
        </div>

        <nav className="nav-list">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = page === item.id || (page === 'detail' && item.id === 'monitors');
            return (
              <button
                key={item.id}
                className={`nav-item ${active ? 'active' : ''}`}
                onClick={() => setPage(item.id)}
              >
                <span className="nav-item-left">
                  <Icon size={16} />
                  {item.label}
                </span>
                {item.id === 'incidents' && openIncidentCount > 0 && (
                  <span className="nav-pill">{openIncidentCount}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
            Infrastructure
          </div>
          <div className="dep-row">
            <span>PostgreSQL</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span className={`dot ${health?.dependencies?.postgres?.ok ? 'ok' : 'err'}`} />
              {health?.dependencies?.postgres?.ok
                ? `${health.dependencies.postgres.latencyMs}ms`
                : 'offline'}
            </span>
          </div>
          <div className="dep-row">
            <span>Redis</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span className={`dot ${health?.dependencies?.redis?.ok ? 'ok' : 'err'}`} />
              {health?.dependencies?.redis?.ok
                ? `${health.dependencies.redis.latencyMs}ms`
                : 'offline'}
            </span>
          </div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-title">{TITLES[page] || 'API Sentinel'}</div>

          <div className="topbar-actions">
            {(page === 'overview' || page === 'detail') && (
              <div className="segmented" role="group" aria-label="Time range">
                {[
                  { label: '6h', value: 6 },
                  { label: '24h', value: 24 },
                  { label: '7d', value: 168 },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    className={hours === opt.value ? 'active' : ''}
                    onClick={() => setHours(opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <button className="btn btn-icon" title="Refresh data" onClick={refreshAll}>
              <RefreshCw size={15} />
            </button>

            <div className={`live-badge ${streamConnected ? 'connected' : ''}`}>
              <span className={`dot ${streamConnected ? 'ok pulse' : 'err'}`} />
              {streamConnected ? 'Live Stream' : 'Reconnecting'}
            </div>
          </div>
        </header>

        <main className="content">
          {page === 'overview' && (
            <Overview
              data={overview}
              liveChecks={liveChecks}
              onSelectMonitor={openMonitorDetail}
            />
          )}

          {page === 'monitors' && (
            <Monitors
              monitors={monitors}
              search={monitorSearch}
              statusFilter={monitorStatusFilter}
              onSearchChange={setMonitorSearch}
              onStatusFilterChange={setMonitorStatusFilter}
              onAdd={() => {
                setEditingMonitor(null);
                setModalOpen(true);
              }}
              onEdit={(m) => {
                setEditingMonitor(m);
                setModalOpen(true);
              }}
              onDelete={handleDeleteMonitor}
              onToggle={handleToggleMonitor}
              onRunNow={handleRunNow}
              onSelect={openMonitorDetail}
            />
          )}

          {page === 'detail' && selectedMonitorId && (
            <MonitorDetail
              monitorId={selectedMonitorId}
              hours={hours}
              onBack={() => setPage('monitors')}
              onRunNow={handleRunNow}
            />
          )}

          {page === 'incidents' && (
            <Incidents
              incidents={incidents}
              statusFilter={incidentStatusFilter}
              onFilterChange={setIncidentStatusFilter}
              onAcknowledge={async (id) => {
                await api.acknowledgeIncident(id);
                showToast('Incident acknowledged', 'info');
                refreshAll();
              }}
              onResolve={async (id) => {
                await api.resolveIncident(id);
                showToast('Incident resolved', 'success');
                refreshAll();
              }}
              onSelectMonitor={openMonitorDetail}
            />
          )}

          {page === 'alerts' && (
            <Alerts
              smtpConfig={smtpConfig}
              rules={alertRules}
              logs={alertLogs}
              monitors={monitors}
              onCreateRule={async (payload) => {
                await api.createAlertRule(payload);
                showToast('Alert rule created', 'success');
                refreshAll();
              }}
              onToggleRule={async (id) => {
                await api.toggleAlertRule(id);
                refreshAll();
              }}
              onDeleteRule={async (id) => {
                await api.deleteAlertRule(id);
                showToast('Alert rule removed', 'info');
                refreshAll();
              }}
              onSendTest={async (email) => {
                const res = await api.sendTestAlert(email);
                showToast(
                  `Test email ${res.alert.delivery_status} for ${email}`,
                  res.alert.delivery_status === 'failed' ? 'error' : 'success'
                );
                refreshAll();
              }}
            />
          )}

          {page === 'reports' && (
            <Reports
              reports={reports}
              onGenerate={async (payload) => {
                const res = await api.generateReport(payload);
                showToast('Uptime report snapshot generated', 'success');
                await refreshAll();
                return res.report;
              }}
              onDelete={async (id) => {
                await api.deleteReport(id);
                showToast('Report deleted', 'info');
                refreshAll();
              }}
            />
          )}
        </main>
      </div>

      {modalOpen && (
        <MonitorModal
          initial={editingMonitor}
          onClose={() => {
            setModalOpen(false);
            setEditingMonitor(null);
          }}
          onSave={handleSaveMonitor}
        />
      )}

      {toast && <div className={`toast ${toast.type}`}>{toast.message}</div>}
    </div>
  );
}
