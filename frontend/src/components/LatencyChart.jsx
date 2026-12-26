import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';

function formatTick(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  return (
    <div
      style={{
        background: '#0b1220',
        border: '1px solid #334155',
        borderRadius: 10,
        padding: '10px 12px',
        fontSize: 12,
        boxShadow: '0 10px 24px rgba(0,0,0,0.45)',
      }}
    >
      <div style={{ color: '#94a3b8', marginBottom: 6 }}>
        {new Date(label).toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })}
      </div>
      {payload.map((entry) => (
        <div
          key={entry.dataKey}
          style={{ display: 'flex', justifyContent: 'space-between', gap: 16, marginBottom: 2 }}
        >
          <span style={{ color: entry.color }}>{entry.name}</span>
          <span className="mono">{entry.value ?? 0} ms</span>
        </div>
      ))}
      {row?.checks != null && (
        <div style={{ color: '#64748b', marginTop: 4, borderTop: '1px solid #1e293b', paddingTop: 4 }}>
          {row.checks} checks · {row.failures || 0} failed
        </div>
      )}
    </div>
  );
}

export function LatencyChart({ data = [], thresholdMs = null, height = 270 }) {
  if (!data.length) {
    return <div className="empty-state">Waiting for latency samples…</div>;
  }

  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
          <defs>
            <linearGradient id="gradAvg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.35} />
              <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.01} />
            </linearGradient>
            <linearGradient id="gradP95" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.22} />
              <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
          <XAxis
            dataKey="bucket"
            tickFormatter={formatTick}
            stroke="#64748b"
            fontSize={11}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            stroke="#64748b"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v) => `${v}ms`}
          />
          <Tooltip content={<CustomTooltip />} />
          {thresholdMs != null && (
            <ReferenceLine
              y={thresholdMs}
              stroke="#ef4444"
              strokeDasharray="4 4"
              label={{ value: `Slow ${thresholdMs}ms`, fill: '#f87171', fontSize: 11, position: 'insideTopRight' }}
            />
          )}
          <Area
            type="monotone"
            dataKey="p95_latency_ms"
            name="P95 Latency"
            stroke="#f59e0b"
            strokeWidth={1.8}
            fill="url(#gradP95)"
            isAnimationActive={false}
          />
          <Area
            type="monotone"
            dataKey="avg_latency_ms"
            name="Avg Latency"
            stroke="#38bdf8"
            strokeWidth={2}
            fill="url(#gradAvg)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
