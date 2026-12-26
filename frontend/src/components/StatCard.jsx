export function StatCard({ label, value, foot, icon: Icon, valueColor }) {
  return (
    <div className="kpi-card">
      <div className="kpi-top">
        <span>{label}</span>
        {Icon && (
          <div className="kpi-icon">
            <Icon size={15} />
          </div>
        )}
      </div>
      <div className="kpi-value" style={valueColor ? { color: valueColor } : undefined}>
        {value}
      </div>
      {foot && <div className="kpi-foot">{foot}</div>}
    </div>
  );
}
