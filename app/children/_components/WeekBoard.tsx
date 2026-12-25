"use client";

// The week, as one list.
//
// Everything owed this week, gathered from four tables into a single
// checklist: the spelling words, the memory verse and recitation, the practice
// the graded papers argued for, and anything a parent sent by hand.
//
// It is the only thing on the page that answers "what is left", so it is flat:
// what is left first, a handful at a time, with what is finished one tap away.
// It used to be grouped under headings that folded shut, which meant the
// answer took five taps to read.

import { useState } from "react";

export interface WeekItem {
  key: string;
  /** The kind of work, for Find. */
  group: string;
  label: string;
  detail?: string | null;
  /** Partial credit, shown as "3 of 10" and counted as a fraction in the total. */
  progress?: { done: number; total: number } | null;
  done: boolean;
  /** The section with the rest of the detail, opened by tapping the row. */
  section?: string;
  /** The one thing to do about this row from here. */
  action?: { label: string; run: () => void; disabled?: boolean; muted?: boolean } | null;
}

const SHOWN = 6;

/** How far through the week. */
export function WeekProgress({ items, note }: { items: WeekItem[]; note?: string | null }) {
  const total = items.length;
  if (total === 0) return null;
  const done = items.reduce((n, it) => n + (it.done ? 1 : it.progress && it.progress.total > 0 ? it.progress.done / it.progress.total : 0), 0);
  const finished = items.filter((it) => it.done).length;
  return (
    <div>
      <div className="meter" role="progressbar" aria-label="This week" aria-valuemin={0} aria-valuemax={total} aria-valuenow={finished}><i style={{ width: `${Math.round((done / total) * 100)}%` }} /></div>
      <p className="muted" style={{ marginTop: 8, fontSize: 15 }}>{finished === total ? "Everything is done" : `${finished} of ${total} done`}{note ? `. ${note}` : ""}</p>
    </div>
  );
}

export function WeekList({ items, emptyNote, onOpen }: { items: WeekItem[]; emptyNote: string; onOpen: (section: string) => void }) {
  const [all, setAll] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const left = items.filter((it) => !it.done);
  const done = items.filter((it) => it.done);
  if (items.length === 0) return <p className="muted">{emptyNote}</p>;
  const rows = [...(all ? left : left.slice(0, SHOWN)), ...(showDone ? done : [])];
  return (
    <div>
      {rows.length > 0 && <div className="plain-card">{rows.map((it) => <Row key={it.key} item={it} onOpen={onOpen} />)}</div>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0 24px" }}>
        {!all && left.length > SHOWN && <button type="button" className="text-btn" onClick={() => setAll(true)}>Show {left.length - SHOWN} more</button>}
        {done.length > 0 && <button type="button" className="text-btn" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>{showDone ? "Hide what’s done" : `Show ${done.length} done`}</button>}
      </div>
    </div>
  );
}

function Row({ item: it, onOpen }: { item: WeekItem; onOpen: (section: string) => void }) {
  const main = (
    <>
      <b style={it.done ? { fontWeight: 400, color: "var(--ios-label-2)", textDecoration: "line-through" } : undefined}>{it.label}</b>
      {(it.detail || (it.progress && !it.done)) && (
        <small>{[it.progress && !it.done ? `${it.progress.done} of ${it.progress.total} practiced` : null, it.detail].filter(Boolean).join(", ")}</small>
      )}
    </>
  );
  return (
    <div className="line">
      {it.section ? <button type="button" className="line-main" onClick={() => onOpen(it.section!)}>{main}</button> : <span className="line-main">{main}</span>}
      {it.action && (
        <button type="button" className="text-btn" disabled={it.action.disabled} aria-label={`${it.action.label}: ${it.label}`} onClick={it.action.run} style={it.action.muted ? { color: "var(--ios-label-2)" } : undefined}>{it.action.label}</button>
      )}
    </div>
  );
}
