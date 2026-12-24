"use client";

import { useState, useTransition } from "react";
import { Chip } from "@/components/ios";
import { LimitRow } from "./LimitRow";
import { saveBudget, deleteBudget } from "../actions";

// Budgets, as a list a person can edit in place.
//
// One row per budget: the bar is this month, the tick on it is the pace, the
// tag says which side of the line the month is on. Editing happens on the
// row, not on another screen; a budget is three numbers and a switch.

export interface BudgetRowData {
  id: string;
  category: string;
  label: string;
  limit: number;
  spent: number;
  pct: number;
  projected: number | null;
  remaining: number;
  daysLeft: number;
  perDayLeft: number | null;
  state: "ok" | "warn" | "projected" | "over";
  warnAtPct: number;
  notifySms: boolean;
  count: number;
}

export interface CategoryOption { value: string; label: string; suggested: number | null; recentMonthly: number | null }

const fmt = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

export default function BudgetList({ rows, categories, smsAvailable }: { rows: BudgetRowData[]; categories: CategoryOption[]; smsAvailable: boolean }) {
  const [editing, setEditing] = useState<string | null>(null);   // budget id, or "new"
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const taken = new Set(rows.map((r) => r.category));
  const available = categories.filter((c) => !taken.has(c.value));

  const save = (id: string | undefined, category: string, v: { limit: number; warnAtPct: number; notifySms: boolean }) => start(async () => {
    const res = await saveBudget({ id, category, monthlyLimit: v.limit, warnAtPct: v.warnAtPct, notifySms: v.notifySms }).catch(() => ({ error: "Check your connection and try again." }));
    setNotice(res.error ? `That didn’t save. ${res.error}` : null);
    if (!res.error) setEditing(null);
  });

  return (
    <div className="stack" id="budgets">
      {notice && <p className="err" role="alert">{notice}</p>}
      {rows.length > 0 && (
        <div className="plain-card">
          {rows.map((r) => (
            <LimitRow key={r.id} label={r.label} spent={r.spent} limit={r.limit} perDay={r.perDayLeft} state={r.state}>
              {editing !== r.id && <button type="button" className="text-btn" aria-label={`Edit ${r.label}`} onClick={() => setEditing(r.id)}>Edit</button>}
              {editing === r.id && (
                <BudgetForm
                  initial={{ id: r.id, category: r.category, label: r.label, limit: r.limit, warnAtPct: r.warnAtPct, notifySms: r.notifySms }}
                  categories={[]} smsAvailable={smsAvailable} pending={pending} onCancel={() => setEditing(null)}
                  onSave={(v) => save(r.id, r.category, v)}
                  onDelete={() => { if (confirm(`Remove the ${r.label.toLowerCase()} limit?`)) start(async () => {
                    const res = await deleteBudget(r.id);
                    setNotice(res.error ? "That didn’t save. Try again." : null);
                    if (!res.error) setEditing(null);
                  }); }}
                />
              )}
            </LimitRow>
          ))}
        </div>
      )}
      {editing === "new" ? (
        <div className="plain-card" style={{ padding: 16 }}>
          <h2 className="sec-title">New limit</h2>
          <BudgetForm initial={null} categories={available} smsAvailable={smsAvailable} pending={pending} onCancel={() => setEditing(null)} onSave={(v) => save(undefined, v.category, v)} />
        </div>
      ) : available.length > 0 && <button type="button" className={`btn2${rows.length ? "" : " btn2--primary"}`} onClick={() => setEditing("new")}>Add a limit</button>}
    </div>
  );
}

function BudgetForm({ initial, categories, smsAvailable, pending, onSave, onDelete, onCancel }: {
  initial: { id: string; category: string; label: string; limit: number; warnAtPct: number; notifySms: boolean } | null;
  categories: CategoryOption[];
  smsAvailable: boolean;
  pending: boolean;
  onSave: (v: { category: string; limit: number; warnAtPct: number; notifySms: boolean }) => void;
  onDelete?: () => void;
  onCancel?: () => void;
}) {
  const [category, setCategory] = useState(initial?.category ?? categories[0]?.value ?? "");
  const [limit, setLimit] = useState<string>(initial ? String(initial.limit) : (categories[0]?.suggested != null ? String(categories[0].suggested) : ""));
  const [warnAtPct, setWarn] = useState(initial?.warnAtPct ?? 80);
  const [notifySms, setSms] = useState(initial?.notifySms ?? false);
  const chosen = categories.find((c) => c.value === category);

  return (
    <div className="stack" style={{ width: "100%", marginTop: 10 }}>
      {!initial && (
        <label className="field-lg field-lg--sm">For
          <select value={category} onChange={(e) => { setCategory(e.target.value); const c = categories.find((x) => x.value === e.target.value); if (c?.suggested != null) setLimit(String(c.suggested)); }}>
            {categories.map((c) => <option key={c.value} value={c.value}>{c.label}{c.recentMonthly != null ? ` (about ${fmt(c.recentMonthly)} a month)` : ""}</option>)}
          </select>
        </label>
      )}
      <label className="field-lg field-lg--sm">Limit for the month
        <input type="number" inputMode="decimal" min={1} step={10} value={limit} onChange={(e) => setLimit(e.target.value)} />
      </label>
      {chosen?.suggested != null && <p className="ios-footnote muted">{fmt(chosen.suggested)} is what the last three months suggest.</p>}
      <div className="stack" style={{ gap: 8 }}>
        <span>Warn me when I’ve used</span>
        <div className="chip-row">{[50, 70, 80, 90, 100].map((p) => <Chip key={p} small selected={warnAtPct === p} onClick={() => setWarn(p)}>{p}%</Chip>)}</div>
      </div>
      <label className="check-row"><input type="checkbox" checked={notifySms} onChange={(e) => setSms(e.target.checked)} disabled={!smsAvailable} />Text me too</label>
      {!smsAvailable && <p className="ios-footnote muted">To get texts, add your phone number in Settings. Alerts always show on Today.</p>}
      <div className="two-up">
        {onCancel && <button type="button" className="btn2" onClick={onCancel}>Cancel</button>}
        <button type="button" className="btn2 btn2--primary" disabled={pending || !category || !(Number(limit) > 0)} onClick={() => onSave({ category, limit: Number(limit), warnAtPct, notifySms })}>{pending ? "Saving…" : "Save"}</button>
      </div>
      {onDelete && <button type="button" className="text-btn text-btn--danger" onClick={onDelete} disabled={pending}>Remove this limit</button>}
    </div>
  );
}
