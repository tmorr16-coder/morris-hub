"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { EVERY_LABEL, type Due, type Every, type SavedBill, type Subscription } from "@/lib/finance/bills";
import { MONEY } from "../../../_components/color";
import { markPaid, removeBill, saveBill } from "../actions";

type Draft = Omit<SavedBill, "id"> & { id?: string };
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: n % 1 ? 2 : 0 });
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const KIND = [["bill", "Bill"], ["subscription", "Subscription"], ["paycheck", "Paycheck"]] as const;

function when(d: string, today: string) {
  const n = Math.round((Date.parse(`${d}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  return n < -1 ? `${-n} days late` : n === -1 ? "1 day late" : n === 0 ? "Due today" : n === 1 ? "Due tomorrow" : `Due ${day(d)}`;
}

export default function BillsClient({ today, saved, due, subs, foundPayday, hasBank }: { today: string; saved: SavedBill[]; due: Due[]; subs: Subscription[]; foundPayday: string | null; hasBank: boolean }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState("");
  const [undo, setUndo] = useState<{ text: string; row: Draft } | null>(null);
  const [busy, start] = useTransition();
  const form = useRef<HTMLDivElement>(null);
  const open = draft !== null;
  useEffect(() => { if (open) form.current?.scrollIntoView({ block: "center" }); }, [open]);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 8000); return () => clearTimeout(t); }, [undo]);

  const run = (f: () => Promise<{ error?: string }>, then?: () => void) => start(async () => {
    setErr("");
    const r = await f().catch(() => ({ error: "That didn’t save. Check your connection and try again." }));
    if (r.error) setErr(r.error); else then?.();
  });
  const blank = (kind: "bill" | "paycheck"): Draft => ({ name: "", amount: 0, every: kind === "paycheck" ? "2weeks" : "month", next_due: today, kind, autopay: kind === "paycheck", on_card: false, match_key: null });
  const edit = (id: string | null, d?: Due) => {
    const b = saved.find((x) => x.id === id);
    setErr("");
    if (b) setDraft({ ...b });
    else if (d) { const s = subs.find((x) => x.found === d.found); setDraft({ name: d.name, amount: d.amount, every: s?.every ?? "month", next_due: d.date, kind: d.subscription ? "subscription" : "bill", autopay: true, on_card: d.onCard, match_key: d.found }); }
  };
  const paychecks = saved.filter((b) => b.kind === "paycheck"), skipped = saved.filter((b) => b.kind === "skip");
  const monthly = subs.reduce((s, x) => s + x.monthly, 0);
  const total = due.reduce((s, d) => s + d.amount, 0);
  // Marking a bill paid moves the whole series, so only its first date can be marked.
  const firstOf = new Set<string>(), canPay = new Set<string>();
  for (const d of due) if (d.id && !firstOf.has(d.id)) { firstOf.add(d.id); if (!d.autopay) canPay.add(d.key); }

  return (
    <div className="page-pad stack stack--lg" style={{ "--section": MONEY } as React.CSSProperties}>
      {!open && <button type="button" className="btn2 btn2--primary" onClick={() => setDraft(blank("bill"))}>Add a bill or paycheck</button>}
      {draft && (
        <div ref={form} onChange={() => err && setErr("")} className="plain-card stack" style={{ padding: 16 }}>
          <h2 className="sec-title">{draft.id || draft.match_key ? `Edit ${draft.name || "this"}` : "Add to your list"}</h2>
          <div className="chip-row">{KIND.map(([k, label]) => <button key={k} type="button" className="ios-chip" aria-pressed={draft.kind === k} onClick={() => setDraft({ ...draft, kind: k })}>{label}</button>)}</div>
          <label className="field-lg field-lg--sm">Name<input value={draft.name} maxLength={80} placeholder={draft.kind === "paycheck" ? "Paycheck" : "Water"} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          <div className="two-up">
            <label className="field-lg field-lg--sm">Amount<input type="number" inputMode="decimal" min={0} step="0.01" value={draft.amount || ""} placeholder="0" onChange={(e) => setDraft({ ...draft, amount: Number(e.target.value) })} /></label>
            <label className="field-lg field-lg--sm">Next date<input type="date" value={draft.next_due} onChange={(e) => setDraft({ ...draft, next_due: e.target.value })} /></label>
          </div>
          <label className="field-lg field-lg--sm">How often<select value={draft.every} onChange={(e) => setDraft({ ...draft, every: e.target.value as Every })}>{(Object.keys(EVERY_LABEL) as Every[]).map((k) => <option key={k} value={k}>{EVERY_LABEL[k]}</option>)}</select></label>
          {draft.kind !== "paycheck" && (
            <>
              <label className="check-row"><input type="checkbox" checked={draft.autopay} onChange={(e) => setDraft({ ...draft, autopay: e.target.checked })} />It pays itself</label>
              <label className="check-row"><input type="checkbox" checked={draft.on_card} onChange={(e) => setDraft({ ...draft, on_card: e.target.checked })} />It goes on a credit card</label>
            </>
          )}
          {err && <p className="err" role="alert">{err}</p>}
          <div className="two-up">
            <button type="button" className="btn2" onClick={() => { setDraft(null); setErr(""); }}>Cancel</button>
            <button type="button" className="btn2 btn2--primary" disabled={busy} onClick={() => run(() => saveBill(draft), () => setDraft(null))}>{busy ? "Saving…" : "Save"}</button>
          </div>
          {draft.id && <button type="button" className="text-btn text-btn--danger" disabled={busy} onClick={() => { const row = saved.find((b) => b.id === draft.id)!; run(() => removeBill(row.id), () => { setDraft(null); setUndo({ text: `${row.name} removed`, row }); }); }}>Remove from my list</button>}
          {!draft.id && draft.match_key && <button type="button" className="text-btn" disabled={busy} onClick={() => { const n = draft.name; run(() => saveBill({ ...draft, kind: "skip" }), () => { setDraft(null); setUndo({ text: `${n} won’t be listed`, row: { ...draft, id: undefined } }); }); }}>This isn’t a bill</button>}
        </div>
      )}
      {err && !open && <p className="err" role="alert">{err}</p>}

<div className="cols"><div className="col">
      <section className="stack">
        <div className="row-between"><h2 className="sec-title">Next 45 days</h2>{due.length > 0 && <span className="muted">{usd(Math.round(total))}</span>}</div>
        {due.length === 0 ? <p className="muted">{hasBank ? "No bills found yet. One shows here after it has come out twice, or as soon as you add it." : "Add your bills here. If you connect a bank, the regular ones are found for you."}</p> : (
          <div className="plain-card">
            {due.map((d) => (
              <div key={d.key} className="line">
                <button type="button" className="line-main" onClick={() => edit(d.id, d)}>
                  <b>{d.name}</b>
                  <small style={d.overdue && !d.found ? { color: "var(--danger)" } : undefined}>{d.found && d.overdue ? `Expected ${day(d.date)}` : when(d.date, today)}{d.onCard ? ", on a card" : d.autopay && d.id ? ", pays itself" : ""}</small>
                </button>
                <span className="ios-num" style={{ textAlign: "right" }}>{d.estimated ? "About " : ""}{usd(d.estimated ? Math.round(d.amount) : d.amount)}</span>
                {canPay.has(d.key) && <button type="button" className="btn2 btn2--sm" disabled={busy} aria-label={`${d.name} is paid`} onClick={() => { const row = saved.find((b) => b.id === d.id)!; run(() => markPaid(row.id, d.date), () => setUndo({ text: `${d.name} paid`, row })); }}>Paid</button>}
              </div>
            ))}
          </div>
        )}
        {due.some((d) => d.found) && <p className="ios-footnote muted">Most of these come from your past transactions. Tap one to correct it or take it off the list.</p>}
      </section>

</div><div className="col">
      {subs.length > 0 && (
        <section className="stack">
          <h2 className="sec-title">Subscriptions</h2>
          <p><b>{usd(Math.round(monthly))} a month</b> <span className="muted">or {usd(Math.round(monthly * 12))} a year</span></p>
          <div className="plain-card">
            {subs.map((s) => (
              <button key={s.id ?? s.found} type="button" className="line" onClick={() => s.id ? edit(s.id) : setDraft({ name: s.name, amount: s.amount, every: s.every, next_due: due.find((d) => d.found === s.found)?.date ?? today, kind: "subscription", autopay: true, on_card: due.find((d) => d.found === s.found)?.onCard ?? false, match_key: s.found })}>
                <span className="line-main"><b>{s.name}</b><small style={s.wentUp ? { color: "var(--danger)" } : undefined}>{s.wentUp ? `Went up ${usd(s.wentUp)}. ` : ""}{EVERY_LABEL[s.every]}</small></span>
                <span className="ios-num">{usd(s.amount)}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="stack">
        <h2 className="sec-title">Paychecks</h2>
        {paychecks.length > 0 ? (
          <div className="plain-card">
            {paychecks.map((b) => <button key={b.id} type="button" className="line" onClick={() => edit(b.id)}><span className="line-main"><b>{b.name}</b><small>{EVERY_LABEL[b.every]}, from {day(b.next_due)}</small></span><span className="ios-num">{usd(b.amount)}</span></button>)}
          </div>
        ) : (
          <div className="plain-card"><div className="line">
            <span className="line-main"><b>{foundPayday ? `Next one around ${day(foundPayday)}` : "None added"}</b><small>{foundPayday ? "Worked out from your deposits. Add it if that’s wrong." : "Adding one makes “free to spend” run to your payday."}</small></span>
            <button type="button" className="btn2 btn2--sm" onClick={() => setDraft({ ...blank("paycheck"), name: "Paycheck", next_due: foundPayday ?? today })}>Add</button>
          </div></div>
        )}
      </section>

      {skipped.length > 0 && (
        <details className="coach">
          <summary>Taken off the list ({skipped.length})</summary>
          <div className="plain-card">{skipped.map((b) => <div key={b.id} className="line"><span className="line-main"><b>{b.name}</b></span><button type="button" className="text-btn" disabled={busy} onClick={() => run(() => removeBill(b.id))}>Put back</button></div>)}</div>
        </details>
      )}

</div></div>
      {undo && (
        <div className="undo-bar" role="status">
          <span>{undo.text}</span>
          <button type="button" onClick={() => { const r = undo.row; setUndo(null); run(() => saveBill(r)); }}>Undo</button>
        </div>
      )}
    </div>
  );
}
