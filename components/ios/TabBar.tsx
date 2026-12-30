"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { TodayIcon, PeopleIcon, HeartIcon, GridIcon } from "./icons";
import { CaptureSheet, type CaptureType, type FamilyMember } from "./CaptureSheet";
import { QuickSheet } from "./QuickSheet";
import { VoiceSheet } from "./VoiceSheet";
import { SideNav } from "./SideNav";
import { useNavMode } from "@/components/NavModeProvider";

type TabKey = "today" | "family" | "health" | "more";
const ICON: Record<TabKey, (p: { "aria-hidden": true }) => React.ReactNode> = {
  today: TodayIcon,
  family: PeopleIcon,
  health: HeartIcon,
  more: GridIcon,
};

const DEFAULT_TABS: { key: TabKey; label: string; href: string }[] = [
  { key: "today", label: "Today", href: "/home" },
  { key: "family", label: "Family", href: "/home/family" },
  { key: "health", label: "Health", href: "/health" },
  { key: "more", label: "Apps", href: "/home/more" },
];

/**
 * The bar at the bottom of every screen, and the menu down the side on a computer. The button in the middle opens Quick:
 * one box for a verse or a question, plus the panel, the news and adding a
 * reminder, so the things reached for most are one tap from anywhere.
 */
export function TabBar({
  current,
  members = [],
  currentUserId,
  sourceApp = "hub",
  tabs = DEFAULT_TABS,
  onSelect,
}: {
  current: TabKey;
  members?: FamilyMember[];
  currentUserId?: string;
  sourceApp?: string;
  tabs?: { key: TabKey; label: string; href: string }[];
  /** When provided, tabs switch in place (call this) instead of navigating. */
  onSelect?: (key: TabKey) => void;
}) {
  const [quickOpen, setQuickOpen] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [capture, setCapture] = useState<CaptureType | null>(null);
  // Ctrl or ⌘ and K opens Quick from anywhere, for hands already on a keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) { e.preventDefault(); setQuickOpen((o) => !o); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const { mode } = useNavMode();
  // The Family/Me slot follows the current scope: solo users (and anyone who
  // toggled "Me" on Today) get a "Me" tab → their personal dashboard.
  const resolvedTabs = mode === "personal"
    ? tabs.map((t) => (t.key === "family" ? { ...t, label: "Me", href: "/home/me" } : t))
    : tabs;
  const half = Math.ceil(resolvedTabs.length / 2);
  const left = resolvedTabs.slice(0, half);
  const right = resolvedTabs.slice(half);

  const tab = (t: { key: TabKey; label: string; href: string }) => {
    const Icon = ICON[t.key];
    const isCurrent = t.key === current;
    if (onSelect) {
      return (
        <button
          key={t.key}
          type="button"
          className="ios-tab"
          aria-current={isCurrent ? "page" : undefined}
          onClick={() => onSelect(t.key)}
        >
          <Icon aria-hidden />
          {t.label}
        </button>
      );
    }
    return (
      <Link key={t.key} href={t.href} className="ios-tab" aria-current={isCurrent ? "page" : undefined}>
        <Icon aria-hidden />
        {t.label}
      </Link>
    );
  };

  return (
    <>
      <SideNav onQuick={() => setQuickOpen(true)} />
      <nav className="ios-tabbar" aria-label="Primary">
        {left.map(tab)}
        <button
          type="button"
          className="ios-tab ios-tab--quick"
          onClick={() => setQuickOpen(true)}
          aria-haspopup="dialog"
        >
          <span>Quick</span>
        </button>
        {right.map(tab)}
      </nav>
      {quickOpen && (
        <QuickSheet
          onClose={() => setQuickOpen(false)}
          onAdd={(type) => { setQuickOpen(false); setCapture(type); }}
          onSpeak={() => { setQuickOpen(false); setSpeaking(true); }}
        />
      )}
      {speaking && <VoiceSheet onClose={() => setSpeaking(false)} />}
      <CaptureSheet
        key={capture ?? "closed"}
        open={capture !== null}
        initialType={capture ?? "reminder"}
        onClose={() => setCapture(null)}
        members={members}
        currentUserId={currentUserId}
        sourceApp={sourceApp}
      />
    </>
  );
}
