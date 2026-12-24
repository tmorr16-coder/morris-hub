const usd = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

/** One monthly limit: what's left, what that is per day, and how full the month is. */
export function LimitRow({ label, spent, limit, perDay, state, children }: { label: string; spent: number; limit: number; perDay: number | null; state: "ok" | "warn" | "projected" | "over"; children?: React.ReactNode }) {
  const left = limit - spent, over = state === "over";
  const say = over ? `${usd(-left)} over` : state === "projected" ? `${usd(left)} left, but heading over` : state === "warn" ? `Close: ${usd(left)} left` : `${usd(left)} left`;
  return (
    <div style={{ padding: "12px 0", borderTop: "1px solid var(--ios-separator)", marginTop: -1 }}>
      <div className="row-between"><b>{label}</b><span className="ios-num">{usd(spent)} <span className="muted">of {usd(limit)}</span></span></div>
      <div className="meter" style={{ margin: "8px 0 6px" }}><i style={{ width: `${Math.min(100, (spent / limit) * 100)}%`, ...(over ? { background: "var(--danger)" } : {}) }} /></div>
      <div className="row-between" style={{ flexWrap: "wrap" }}>
        <span className="ios-footnote" style={{ color: state === "ok" ? "var(--ios-label-2)" : "var(--danger)" }}>{say}{!over && perDay != null ? `, about ${usd(perDay)} a day` : ""}</span>
        {children}
      </div>
    </div>
  );
}
