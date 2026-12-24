import Link from "next/link";

const TABS = [["Read", "/bible/dashboard"], ["Sermons", "/bible/sermons"], ["Research", "/bible/search"]] as const;

export function BibleTabs({ current }: { current: (typeof TABS)[number][0] }) {
  return (
    <nav className="page-tabs" aria-label="Bible">
      {TABS.map(([label, href]) => <Link key={href} href={href} aria-current={label === current ? "page" : undefined}>{label}</Link>)}
    </nav>
  );
}
