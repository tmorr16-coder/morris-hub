"use client";

// Production, props-driven presentation of the iOS-native Today hub. The server
// /home page maps its real data into these props and renders this inside an
// <IOSScreen>. The /ios-demo TodayScreen feeds it mock props — so this exact
// component is what ships. No data fetching here; presentation only.

import { useState } from "react";
import Link from "next/link";
import {
  LargeTitle, Group, Cell, IconBadge,
  GlanceGrid, GlanceTile, Segmented, SeverityBadge, AskMorrisPill, Icons,
  type Severity,
} from "@/components/ios";
import { useNavMode } from "@/components/NavModeProvider";
import ItemActionSheet, { isActionable, type SheetTarget } from "./ItemActionSheet";

export type ItemKind = "reminder" | "course_reminder" | "todo" | "workout" | "conflict" | "other";

export type GlanceKey = "weather" | "reminders" | "health" | "money";
export interface GlanceItem { value: React.ReactNode; sub?: React.ReactNode; badge?: React.ReactNode; href: string; }

export interface AttentionItem { id: string; severity: Severity; title: string; context: React.ReactNode; category: string; href: string; kind: ItemKind; actionId: string; }
export interface TimelineRow { id: string; time: string; label: string; category: string; kind: ItemKind; actionId: string; href?: string; }
export interface PriorityRow { id: string; title: string; done?: boolean; flag?: string; }
export interface FamilyRow { id: string; name: string; status: string; color: string; initial: string; href: string; }

export interface TodayHubProps {
  firstName: string;
  dateLabel: string;
  greeting: string;
  glance: Partial<Record<GlanceKey, GlanceItem>>;
  attention: AttentionItem[];
  timeline: TimelineRow[];
  priorities: PriorityRow[];
  family: FamilyRow[];
  onOpenMoney?: () => void;
  onOpenAsk?: () => void;
  /** Called with the todo id and its NEW completed state. */
  onToggleTodo?: (id: string, completed: boolean) => void;
  /** Mark an attention/timeline/todo item done (drops it from Today). */
  onCompleteItem?: (kind: ItemKind, actionId: string) => void;
  /** Delete the underlying reminder/todo. */
  onDeleteItem?: (kind: ItemKind, actionId: string) => void;
  /** Snooze a reminder to an ISO timestamp (drops it from Today). */
  onSnoozeItem?: (actionId: string, until: string) => void;
  /** Edit an item's title and/or due date. */
  onEditItem?: (kind: ItemKind, actionId: string, patch: { title?: string; due?: string | null }) => void;
  /** Quick-actions row rendered under the glance grid. */
  quickActions?: React.ReactNode;
  /** Setup/activation checklist, shown near the top until setup is complete. */
  setupChecklist?: React.ReactNode;
  /** The one child pinned to this user's Today, under the glance grid. */
  pinnedChild?: React.ReactNode;
  /** Streamed server sections (markets, news) rendered under Ask Morris. */
  slot?: React.ReactNode;
}

// category → SF-symbol-style icon + accent color
const CAT: Record<string, { icon: React.ReactNode; color: string }> = {
  workout: { icon: <Icons.DumbbellIcon />, color: "var(--ios-green)" },
  health: { icon: <Icons.HeartIcon />, color: "var(--ios-green)" },
  medication: { icon: <Icons.PillIcon />, color: "var(--ios-green)" },
  bill: { icon: <Icons.WalletIcon />, color: "var(--ios-finance)" },
  finance: { icon: <Icons.WalletIcon />, color: "var(--ios-finance)" },
  appointment: { icon: <Icons.CalendarIcon />, color: "var(--ios-orange)" },
  calendar: { icon: <Icons.CalendarIcon />, color: "var(--ios-orange)" },
  family: { icon: <Icons.PeopleIcon />, color: "var(--ios-orange)" },
  work: { icon: <Icons.BriefcaseIcon />, color: "var(--ios-tint)" },
  course: { icon: <Icons.BookIcon />, color: "var(--ios-tint)" },
  todo: { icon: <Icons.ChecklistIcon />, color: "var(--ios-tint)" },
  general: { icon: <Icons.BellIcon />, color: "var(--ios-tint)" },
};
const cat = (k: string) => CAT[k] ?? CAT.general;

const SunIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </svg>
);

const GLANCE_META: Record<GlanceKey, { label: string; accent: string; icon: React.ReactNode }> = {
  weather: { label: "Weather", accent: "var(--ios-travel)", icon: <SunIcon /> },
  reminders: { label: "Reminders", accent: "var(--ios-orange)", icon: <Icons.BellIcon /> },
  health: { label: "Health", accent: "var(--ios-health)", icon: <Icons.HeartIcon /> },
  money: { label: "Money", accent: "var(--ios-money)", icon: <Icons.WalletIcon /> },
};
const GLANCE_ORDER: GlanceKey[] = ["weather", "reminders", "health", "money"];

export default function TodayHubIOS({
  firstName, dateLabel, greeting, glance, attention, timeline, priorities, family,
  onOpenMoney, onOpenAsk, onToggleTodo,
  onCompleteItem, onDeleteItem, onSnoozeItem, onEditItem,
  quickActions, setupChecklist, pinnedChild, slot,
}: TodayHubProps) {
  // Scope lives in the shared nav context so toggling here also updates the
  // footer's Family/Me tab (and vice-versa), and persists across screens.
  const { personal, mode, setMode } = useNavMode();
  const glanceKeys = GLANCE_ORDER.filter((k) => glance[k]);

  // "Next up" — surface the single most immediate item (top attention item, else
  // the next scheduled plan row) as a prominent card, and drop it from the list
  // below so it isn't shown twice.
  const nextUp = attention[0] ?? null;
  const attentionRest = nextUp ? attention.slice(1) : attention;

  // Which item's action sheet is open (null = closed).
  const [sheet, setSheet] = useState<SheetTarget | null>(null);

  return (
    <>
      <LargeTitle
        title={`${greeting}, ${firstName}`}
        subtitle={dateLabel}
        avatarInitial={firstName[0]?.toUpperCase()}
        onCompose={onOpenAsk}
        composeLabel="Ask Morris"
        composeIcon={<Icons.SparkleIcon aria-hidden style={{ width: 24, height: 24 }} />}
      />

      {/* Solo users have no "family" scope — hide the toggle and show only their own view. */}
      {!personal && (
        <Segmented
          ariaLabel="Scope"
          value={mode}
          onChange={setMode}
          options={[{ value: "family", label: "Family" }, { value: "personal", label: "Me" }]}
        />
      )}

      {setupChecklist}

      <div className="two-up" style={{ padding: "14px 16px 0" }}>
        <Link className="tile tile--news" href="/news"><b>News</b><span>Today’s stories</span></Link>
        <Link className="tile tile--panel" href="/home/ask/compare"><b>Panel</b><span>Ask several AIs at once</span></Link>
      </div>

      {glanceKeys.length > 0 && (
        <GlanceGrid>
          {glanceKeys.map((k) => {
            const g = glance[k]!;
            const meta = GLANCE_META[k];
            return (
              <GlanceTile
                key={k}
                label={meta.label}
                accent={meta.accent}
                icon={g.badge == null ? meta.icon : undefined}
                badge={g.badge}
                value={g.value}
                sub={g.sub}
                href={g.href}
                onClick={k === "money" ? onOpenMoney : undefined}
              />
            );
          })}
        </GlanceGrid>
      )}

      {pinnedChild}

      {nextUp && (() => {
        const c = cat(nextUp.category);
        const act = nextUp.actionId && isActionable(nextUp.kind);
        const open = act
          ? () => setSheet({ kind: nextUp.kind, actionId: nextUp.actionId, title: nextUp.title, href: nextUp.href })
          : undefined;
        const inner = (
          <>
            <div className="ios-caption" style={{ color: "var(--ios-label-2)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>Next up</div>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <IconBadge color={c.color}>{c.icon}</IconBadge>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="ios-headline" style={{ color: "var(--ios-label)" }}>{nextUp.title}</div>
                <div className="ios-footnote" style={{ color: "var(--ios-label-2)", marginTop: 1 }}><SeverityBadge level={nextUp.severity} /> · {nextUp.context}</div>
              </div>
              <span className="ios-chevron" aria-hidden><Icons.ChevronRight /></span>
            </div>
          </>
        );
        const style: React.CSSProperties = { display: "block", width: "calc(100% - 32px)", textAlign: "left", background: "var(--ios-cell)", borderRadius: "var(--ios-radius-card)", padding: 16, margin: "4px 16px 0", border: "none", cursor: "pointer" };
        return act
          ? <button onClick={open} style={style}>{inner}</button>
          : <a href={nextUp.href} style={{ ...style, textDecoration: "none" }}>{inner}</a>;
      })()}

      {quickActions}

      <AskMorrisPill onClick={onOpenAsk} />

      {slot}

      {attentionRest.length > 0 && (
        <Group header="Needs attention" id="needs-attention">
          {attentionRest.map((a) => {
            const c = cat(a.category);
            const act = a.actionId && isActionable(a.kind);
            return (
              <Cell
                key={a.id}
                lead={<IconBadge color={c.color}>{c.icon}</IconBadge>}
                title={a.title}
                subtitle={<><SeverityBadge level={a.severity} /> · {a.context}</>}
                {...(act
                  ? { onClick: () => setSheet({ kind: a.kind, actionId: a.actionId, title: a.title, href: a.href }) }
                  : { href: a.href })}
              />
            );
          })}
        </Group>
      )}

      {timeline.length > 0 && (
        <Group header="Today's plan" id="today-plan">
          {timeline.map((t) => {
            const c = cat(t.category);
            const act = t.actionId && isActionable(t.kind);
            return (
              <Cell
                key={t.id}
                insetSeparator
                lead={<span className="ios-num ios-footnote" style={{ width: 62, color: "var(--ios-label-2)" }}>{t.time}</span>}
                title={t.label}
                trailing={<IconBadge color={c.color}>{c.icon}</IconBadge>}
                chevron={false}
                {...(act
                  ? { onClick: () => setSheet({ kind: t.kind, actionId: t.actionId, title: t.label, href: t.href }) }
                  : {})}
              />
            );
          })}
        </Group>
      )}

      {mode === "personal" && priorities.length > 0 && (
        <Group header="My priorities" footer="Tap a task to edit or delete it.">
          {priorities.map((p) => (
            <Cell
              key={p.id}
              onClick={() => setSheet({ kind: "todo", actionId: p.id, title: p.title, href: "/home/tasks" })}
              chevron={false}
              lead={<TodoCircle checked={p.done} onClick={onToggleTodo ? () => onToggleTodo(p.id, !p.done) : undefined} />}
              title={p.done ? <s style={{ color: "var(--ios-label-2)" }}>{p.title}</s> : p.title}
              subtitle={p.flag ? <span style={{ color: "var(--ios-red)" }}>{p.flag}</span> : undefined}
            />
          ))}
        </Group>
      )}

      {mode === "family" && family.length > 0 && (
        <Group header="Family" id="family">
          {family.map((m) => (
            <Cell
              key={m.id}
              lead={<span aria-hidden style={{ width: 30, height: 30, borderRadius: "50%", background: m.color, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 600, boxShadow: "inset 0 0.5px 0 rgba(255,255,255,0.25), 0 1px 2px rgba(16,24,40,0.14)" }}>{m.initial}</span>}
              title={m.name}
              subtitle={m.status}
              href={m.href}
            />
          ))}
        </Group>
      )}

      <div style={{ height: 12 }} />

      {sheet && (
        <ItemActionSheet
          key={sheet.actionId}
          target={sheet}
          onClose={() => setSheet(null)}
          onComplete={(kind, id) => onCompleteItem?.(kind, id)}
          onDelete={(kind, id) => onDeleteItem?.(kind, id)}
          onSnooze={(id, until) => onSnoozeItem?.(id, until)}
          onEdit={(kind, id, patch) => onEditItem?.(kind, id, patch)}
        />
      )}
    </>
  );
}

function TodoCircle({ checked, onClick }: { checked?: boolean; onClick?: () => void }) {
  const dot = (
    <span
      aria-hidden
      style={{
        width: 22, height: 22, borderRadius: "50%",
        border: `1.7px solid ${checked ? "var(--ios-green)" : "var(--ios-label-3)"}`,
        background: checked ? "var(--ios-green)" : "transparent",
        display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
      }}
    >
      {checked && <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L19 7" /></svg>}
    </span>
  );
  // Rendered as role="button" (not a <button>) because the surrounding priority
  // row is itself a <button> that opens the action sheet — nesting real buttons
  // is invalid DOM. stopPropagation keeps a circle tap from opening the sheet.
  if (onClick) return (
    <span
      role="button"
      tabIndex={0}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClick(); }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onClick(); }
      }}
      aria-label={checked ? "Mark incomplete" : "Mark complete"}
      style={{ display: "flex" }}
    >
      {dot}
    </span>
  );
  return dot;
}
