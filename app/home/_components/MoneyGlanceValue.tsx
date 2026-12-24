/** The net worth trend on Today. A percentage only: this screen is glanced at. */
export default function MoneyGlanceValue({ pct }: { pct: number | null }) {
  if (pct == null) return <>Tracking</>;
  return <span style={{ color: pct >= 0 ? "var(--ios-green)" : "var(--ios-red)" }}>{pct >= 0 ? "▲" : "▼"} {Math.abs(pct).toFixed(1)}%</span>;
}
