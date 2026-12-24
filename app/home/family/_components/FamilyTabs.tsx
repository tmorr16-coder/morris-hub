import Link from "next/link";

const TABS = [["Week", "/home/family"], ["Together", "/home/family/together"], ["Home", "/home/family?view=home"], ["Calendar", "/home/family/calendar"]] as const;

export function FamilyTabs({ current }: { current: (typeof TABS)[number][0] }) {
  return (
    <nav className="page-tabs" aria-label="Family" style={{ "--section": "light-dark(#6D35A8, #B98AE8)" } as React.CSSProperties}>
      {TABS.map(([label, href]) => <Link key={href} href={href} aria-current={label === current ? "page" : undefined}>{label}</Link>)}
    </nav>
  );
}
