import Link from "next/link";

const TABS = [["Plan", "/career"], ["People", "/career/20"], ["Wins", "/career/70"], ["Advisor", "/career/advisor"]] as const;

export function CareerTabs({ current }: { current: (typeof TABS)[number][0] }) {
  return (
    <nav className="page-tabs" aria-label="Career" style={{ "--section": "#0B7A66" } as React.CSSProperties}>
      {TABS.map(([label, href]) => <Link key={href} href={href} aria-current={label === current ? "page" : undefined}>{label}</Link>)}
    </nav>
  );
}
