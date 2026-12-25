"use client";

// Today. The server page (app/home/page.tsx) maps real data into these props;
// HomeClient holds the lists so a tap applies at once. Presentation only.
//
// Order is the point: the one thing worth knowing, what needs you, the day,
// then family. Everything that is a shortcut lives in Quick and Apps.

import { useState } from "react";
import Link from "next/link";
import type { Severity } from "@/components/ios";
import { useNavMode } from "@/components/NavModeProvider";
import { dayBrief, overlaps } from "@/lib/day-brief";
import ItemActionSheet, { isActionable, type SheetTarget } from "./ItemActionSheet";

export type ItemKind = "reminder" | "course_reminder" | "todo" | "workout" | "conflict" | "other";

export type GlanceKey = "weather" | "reminders" | "health" | "money";
export interface GlanceItem { value: React.ReactNode; sub?: React.ReactNode; badge?: React.ReactNode; href: string; }

export interface AttentionItem { id: string; severity: Severity; title: string; context: React.ReactNode; category: string; href: string; kind: ItemKind; actionId: string; /** Label for items that open somewhere instead of being ticked off. */ action?: string; bill?: boolean; }
export interface TimelineRow { id: string; time: string; label: string; category: string; kind: ItemKind; actionId: string; href?: string; mins?: number | null; person?: string; }
export interface PriorityRow { id: string; title: string; done?: boolean; flag?: string; }
export interface FamilyRow { id: string; name: string; status: string; color: string; initial: string; href: string; }

export interface TodayHubProps {
  firstName: string;
  dateLabel: string;
  greeting: string;
  /** Minutes after local midnight when the page was made. */
  nowMins?: number;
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
  /** Setup/activation checklist, shown near the top until setup is complete. */
  setupChecklist?: React.ReactNode;
  /** The one child pinned to this user's Today, under the glance grid. */
  pinnedChild?: React.ReactNode;
  /** Streamed server sections (markets, news) rendered under Ask Morris. */
  slot?: React.ReactNode;
}

const NEEDS_SHOWN = 4;

export default function TodayHubIOS({
  firstName, dateLabel, greeting, nowMins = 0, glance, attention, timeline, priorities, family,
  onOpenMoney, onOpenAsk, onToggleTodo,
  onCompleteItem, onDeleteItem, onSnoozeItem, onEditItem,
  setupChecklist, pinnedChild, slot,
}: TodayHubProps) {
  const { personal, mode, setMode } = useNavMode();
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const [showAll, setShowAll] = useState(false);

  // The overlap is what the card at the top is for; it isn't also a chore.
  const needs = attention.filter((a) => a.kind !== "conflict");
  const shown = showAll ? needs : needs.slice(0, NEEDS_SHOWN);
  const waiting = new Set(needs.map((a) => a.actionId).filter(Boolean));
  const day = timeline.filter((t) => (t.mins ?? null) !== null || !waiting.has(t.actionId));
  const items = day.map((t) => ({ id: t.id, label: t.label, time: t.time, mins: t.mins ?? null }));
  const brief = dayBrief(items, needs, nowMins);
  const clash = new Set(overlaps(items).flat().map((d) => d.id));

  const openSheet = (i: { kind: ItemKind; actionId: string; href?: string }, title: string) => setSheet({ kind: i.kind, actionId: i.actionId, title, href: i.href });
  const briefItem = brief.kind === "item" ? needs.find((a) => a.id === brief.id) : null;
  const briefRow = brief.kind === "overlap" ? day.find((t) => t.id === brief.ids[1]) : brief.kind === "next" ? day.find((t) => t.id === brief.id) : null;
  const briefAct = briefItem && isActionable(briefItem.kind)
    ? <button type="button" className="btn2" onClick={() => onCompleteItem?.(briefItem.kind, briefItem.actionId)}>Mark done</button>
    : briefItem ? <Link className="btn2" href={briefItem.href}>{briefItem.action ?? "Open"}</Link>
    : briefRow && isActionable(briefRow.kind) ? <button type="button" className="btn2" onClick={() => openSheet(briefRow, briefRow.label)}>{brief.kind === "overlap" ? "Change time" : "Open"}</button>
    : briefRow?.href ? <Link className="btn2" href={briefRow.href}>Open</Link> : null;

  return (
    <div className="page-pad stack stack--lg today">
      <header className="today-head">
        <div>
          <p>{dateLabel}</p>
          <h1 className="ios-large-title">{greeting}, {firstName}</h1>
        </div>
        <Link href="/settings" className="today-avatar" aria-label="Settings">{firstName[0]?.toUpperCase()}</Link>
      </header>

      <div className="stack">
        <section className="hero" aria-label="Your day in a sentence">
          <div>
            <p className="hero-lead">{brief.text}</p>
            {glance.weather && <p className="hero-weather"><Link href={glance.weather.href}>{glance.weather.value} <span>{glance.weather.sub}</span></Link></p>}
          </div>
          <div className="two-up">
            {briefAct}
            <button type="button" className={briefAct ? "btn2 btn2--ghost" : "btn2"} onClick={onOpenAsk}>Ask Morris</button>
          </div>
        </section>
        <div className="two-up">
          <Link className="tile tile--news" href="/news"><b>News</b><span>Today’s stories</span></Link>
          <Link className="tile tile--panel" href="/home/ask/compare"><b>Panel</b><span>Ask several AIs</span></Link>
        </div>
      </div>

<div className="cols"><div className="col">
      <section className="stack" id="needs-attention">
        <div className="row-between"><h2 className="sec-title">Needs you</h2><span className="ios-subhead muted">{needs.length ? `${needs.length} left` : "All clear"}</span></div>
        {needs.length > 0 && (
          <div className="plain-card">
            {shown.map((a) => {
              const act = a.actionId && isActionable(a.kind);
              const text = <><b>{a.title}</b><small>{a.context}</small></>;
              return (
                <div className="line" key={a.id}>
                  {act ? <button type="button" className="line-main" onClick={() => openSheet(a, a.title)}>{text}</button> : <Link className="line-main" href={a.href}>{text}</Link>}
                  {act
                    ? <button type="button" className="btn2 btn2--sm" aria-label={`${a.bill ? "Paid" : "Done"}: ${a.title}`} onClick={() => onCompleteItem?.(a.kind, a.actionId)}>{a.bill ? "Paid" : "Done"}</button>
                    : <Link className="btn2 btn2--sm" aria-label={`${a.action ?? "Open"}: ${a.title}`} href={a.href}>{a.action && a.action.length < 9 ? a.action : "Open"}</Link>}
                </div>
              );
            })}
          </div>
        )}
        {needs.length > NEEDS_SHOWN && <button type="button" className="text-btn text-btn--start" onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : `Show ${needs.length - NEEDS_SHOWN} more`}</button>}
      </section>

      <section className="stack" id="today-plan">
        <div className="row-between"><h2 className="sec-title">The day</h2><Link className="text-btn" href="/home/family/calendar">Calendar</Link></div>
        {day.length === 0 ? <p className="ios-subhead muted">Nothing on the calendar today.</p> : (
          <div className="day-list">
            {day.map((t) => {
              const text = <><span className="day-time">{t.time}</span><span>{t.label}{t.person ? <small>{t.person}</small> : null}{clash.has(t.id) ? <em> overlaps</em> : null}</span></>;
              const cls = `day-row${clash.has(t.id) ? " is-clash" : ""}${t.mins != null && t.mins < nowMins ? " is-past" : ""}`;
              return t.actionId && isActionable(t.kind)
                ? <button type="button" key={t.id} className={cls} onClick={() => openSheet(t, t.label)}>{text}</button>
                : t.href ? <Link key={t.id} className={cls} href={t.href}>{text}</Link> : <div key={t.id} className={cls}>{text}</div>;
            })}
          </div>
        )}
      </section>

</div><div className="col">
      {(mode === "personal" || personal) && priorities.length > 0 && (
        <section className="stack">
          <div className="row-between"><h2 className="sec-title">To do</h2><Link className="text-btn" href="/home/tasks">All</Link></div>
          <div className="plain-card">
            {priorities.slice(0, 6).map((p) => (
              <div className="line" key={p.id}>
                <TodoCircle checked={p.done} onClick={onToggleTodo ? () => onToggleTodo(p.id, !p.done) : undefined} />
                <button type="button" className="line-main" onClick={() => setSheet({ kind: "todo", actionId: p.id, title: p.title, href: "/home/tasks" })}>
                  <b>{p.done ? <s>{p.title}</s> : p.title}</b>{p.flag && <small>{p.flag}</small>}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {!personal && (
        <section className="stack" id="family">
          <div className="row-between">
            <h2 className="sec-title">Family</h2>
            <button type="button" className="text-btn" onClick={() => setMode(mode === "personal" ? "family" : "personal")}>{mode === "personal" ? "Show family" : "Just me"}</button>
          </div>
          {mode === "family" && (
            <div className="fam-grid">
              {family.map((m) => <Link key={m.id} href={m.href}><b>{m.name}</b><small>{m.status}</small></Link>)}
            </div>
          )}
        </section>
      )}

      {pinnedChild && <div className="bleed">{pinnedChild}</div>}

      {(glance.health || glance.money) && (
        <section className="stack">
          <h2 className="sec-title">At a glance</h2>
          <div className="plain-card">
            {glance.health && <Link className="line" href={glance.health.href}><span className="line-main"><b>Steps</b><small>{glance.health.sub}</small></span><span className="line-num">{glance.health.value}</span></Link>}
            {glance.money && <button type="button" className="line" onClick={onOpenMoney}><span className="line-main"><b>Money</b><small>{glance.money.sub}</small></span><span className="line-num">{glance.money.value}</span></button>}
          </div>
        </section>
      )}

      {slot && <div className="bleed">{slot}</div>}
      {setupChecklist && <div className="bleed">{setupChecklist}</div>}

</div></div>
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
    </div>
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
  return onClick ? (
    <button type="button" onClick={onClick} aria-label={checked ? "Mark incomplete" : "Mark complete"} style={{ display: "grid", placeItems: "center", width: 44, height: 44, marginLeft: -11, flex: "none" }}>
      {dot}
    </button>
  ) : dot;
}
