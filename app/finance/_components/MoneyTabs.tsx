import Link from "next/link";
import { MONEY } from "./color";
import { SyncBar } from "./SyncBar";

const TABS = [["Overview", "/finance/dashboard"], ["Bills", "/finance/dashboard/bills"], ["Spending", "/finance/dashboard/insights"], ["Accounts", "/finance/dashboard/settings"], ["Plan", "/finance/retirement"]] as const;

export function MoneyTabs({ current }: { current: (typeof TABS)[number][0] }) {
  return (
    <>
    <nav className="page-tabs page-tabs--5" aria-label="Money" style={{ "--section": MONEY } as React.CSSProperties}>
      {TABS.map(([label, href]) => <Link key={href} href={href} aria-current={label === current ? "page" : undefined}>{label}</Link>)}
    </nav>
    <SyncBar />
    </>
  );
}
