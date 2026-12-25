"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import * as Icons from "./icons";
import { useNavMode } from "@/components/NavModeProvider";

type Item = { label: string; href: string; icon: keyof typeof Icons; at: string[]; needs?: string };

/** Everything reached for often, one click away. `at` is where each one is "current". */
const MAIN: Item[] = [
  { label: "Today", href: "/home", icon: "TodayIcon", at: ["/home"] },
  { label: "Family", href: "/home/family", icon: "PeopleIcon", at: ["/home/family", "/children"] },
  { label: "Health", href: "/health", icon: "HeartIcon", at: ["/health"], needs: "health" },
  { label: "Money", href: "/finance/dashboard", icon: "WalletIcon", at: ["/finance"], needs: "finance" },
  { label: "Bible", href: "/bible/dashboard", icon: "BookIcon", at: ["/bible"], needs: "bible" },
  { label: "Career", href: "/career", icon: "BriefcaseIcon", at: ["/career"], needs: "career" },
  { label: "Travel", href: "/travel", icon: "PlaneIcon", at: ["/travel"] },
  { label: "News", href: "/news", icon: "NewsIcon", at: ["/news"] },
  { label: "Ask Morris", href: "/home/ask", icon: "ComposeIcon", at: ["/home/ask"] },
  { label: "Panel", href: "/home/ask/compare", icon: "SparkleIcon", at: ["/home/ask/compare"] },
  { label: "Tasks", href: "/home/tasks", icon: "ChecklistIcon", at: ["/home/tasks"] },
];
const FOOT: Item[] = [
  { label: "All apps", href: "/home/more", icon: "GridIcon", at: ["/home/more"] },
  { label: "Settings", href: "/settings", icon: "GearIcon", at: ["/settings", "/home/settings"] },
];

/** The menu down the side on a computer. The bottom bar takes its place on a phone or tablet. */
export function SideNav({ onQuick }: { onQuick: () => void }) {
  const path = usePathname() ?? "";
  const { mode, apps, kids } = useNavMode();
  const main = MAIN.filter((i) => !i.needs || !apps?.length || apps.includes(i.needs))
    .map((i) => (i.label === "Family" && mode === "personal" ? { ...i, label: "Me", href: "/home/me", at: ["/home/me"] } : i))
    // Each young child sits right under Family.
    .flatMap((i): Item[] => (i.at.includes("/home/family") || i.at.includes("/home/me") ? [i, ...kids.map((k): Item => ({ label: k.name, href: `/children/${k.id}`, icon: "PersonIcon", at: [`/children/${k.id}`] }))] : [i]));
  // The longest match wins, so Tasks doesn't also light up Today.
  const here = [...main, ...FOOT].flatMap((i) => i.at.map((a) => ({ i, a }))).filter(({ a }) => path === a || (a !== "/home" && path.startsWith(`${a}/`))).sort((x, y) => y.a.length - x.a.length)[0]?.i.label;
  const link = (i: Item) => {
    const Icon = Icons[i.icon];
    return <Link key={i.label} href={i.href} aria-current={here === i.label ? "page" : undefined}><Icon aria-hidden />{i.label}</Link>;
  };
  return (
    <nav className="side-nav" aria-label="Main menu">
      <Link href="/home" className="side-brand">morrisai.family</Link>
      <button type="button" className="btn2 btn2--primary" onClick={onQuick} aria-haspopup="dialog" aria-keyshortcuts="Meta+K Control+K" title="Quick (Ctrl or ⌘ and K)">Quick</button>
      <div>{main.map(link)}</div>
      <div className="side-foot">{FOOT.map(link)}</div>
    </nav>
  );
}
