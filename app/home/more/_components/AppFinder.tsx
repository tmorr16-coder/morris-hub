"use client";

import { useState } from "react";
import { Cell, Group, IconBadge, Icons } from "@/components/ios";

export interface AppEntry { group: string; title: string; sub: string; href: string; color: string; icon: string; find: string }

const ICONS: Record<string, React.ReactNode> = {
  Book: <Icons.BookIcon />, News: <Icons.NewsIcon />, Sparkle: <Icons.SparkleIcon />, Wallet: <Icons.WalletIcon />, Chart: <Icons.ChartIcon />,
  Checklist: <Icons.ChecklistIcon />, TrendUp: <Icons.TrendUpIcon />, Plane: <Icons.PlaneIcon />, Briefcase: <Icons.BriefcaseIcon />, People: <Icons.PeopleIcon />,
  Compose: <Icons.ComposeIcon />, Person: <Icons.PersonIcon />, Gear: <Icons.GearIcon />,
};

export default function AppFinder({ apps }: { apps: AppEntry[] }) {
  const [q, setQ] = useState("");
  const t = q.trim().toLowerCase();
  const shown = t ? apps.filter((a) => `${a.title} ${a.sub} ${a.find}`.toLowerCase().includes(t)) : apps;
  const groups = [...new Set(shown.map((a) => a.group))];
  return (
    <>
      <div className="page-pad" style={{ paddingBottom: 0 }}>
        <input className="field" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a screen" placeholder="Find a screen" autoComplete="off" />
      </div>
      <div className="flow">
      {groups.map((g) => (
        <Group key={g} header={g}>
          {shown.filter((a) => a.group === g).map((a) => (
            <Cell key={a.href} href={a.href} title={a.title} subtitle={a.sub}
              lead={<IconBadge color={a.color === "grey" ? "#8E8E93" : `var(--ios-${a.color})`}>{ICONS[a.icon]}</IconBadge>} />
          ))}
        </Group>
      ))}
      </div>
      {!shown.length && <p className="ios-subhead" style={{ padding: "20px 16px" }}>Nothing matches “{q}”.</p>}
      <div style={{ height: 20 }} />
    </>
  );
}
