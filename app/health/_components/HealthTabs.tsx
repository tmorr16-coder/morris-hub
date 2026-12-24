import Link from "next/link";

const TABS = [["Today", "/health"], ["Train", "/health/train"], ["Records", "/health/records"], ["Trends", "/health?view=trends"]] as const;

export function HealthTabs({ current }: { current: (typeof TABS)[number][0] }) {
  return (
    <nav className="page-tabs" aria-label="Health" style={{ "--section": "light-dark(#14833F, #5FD08A)" } as React.CSSProperties}>
      {TABS.map(([label, href]) => <Link key={href} href={href} aria-current={label === current ? "page" : undefined}>{label}</Link>)}
    </nav>
  );
}
