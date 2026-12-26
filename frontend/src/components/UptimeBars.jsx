export function UptimeBars({ heartbeats = [], slots = 36 }) {
  const items = heartbeats.slice(-slots);
  const padCount = Math.max(0, slots - items.length);

  return (
    <div className="heartbeat-strip" aria-label="Recent check status history">
      {Array.from({ length: padCount }).map((_, idx) => (
        <span key={`pad-${idx}`} className="hb-bar hb-empty" title="No data yet" />
      ))}
      {items.map((hb, idx) => {
        const cls =
          hb.status === 'up'
            ? 'hb-up'
            : hb.status === 'degraded'
              ? 'hb-degraded'
              : 'hb-down';
        const time = hb.checked_at ? new Date(hb.checked_at).toLocaleTimeString() : '';
        const title = `${hb.status.toUpperCase()} · ${hb.latency_ms}ms · HTTP ${hb.status_code ?? 'ERR'} · ${time}`;
        return <span key={hb.id || `${hb.checked_at}-${idx}`} className={`hb-bar ${cls}`} title={title} />;
      })}
    </div>
  );
}
