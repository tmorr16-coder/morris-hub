"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BUCKETS, bucketOf, sortTasks, whenText, type Bucket, type TaskItem } from "@/lib/task-list";
import { addReminder, addTodo, completeCourseReminder, completeReminder, deleteReminder, deleteTodo, reopenItem, snoozeReminder, toggleTodo, updateReminder, updateTodo } from "../../actions";
import type { Recurrence } from "@/lib/reminders";

const REPEAT: [Recurrence, string][] = [["once", "Doesn’t repeat"], ["daily", "Every day"], ["weekly", "Every week"], ["biweekly", "Every 2 weeks"], ["monthly", "Every month"], ["quarterly", "Every 3 months"], ["yearly", "Every year"]];
const localInput = (iso: string) => { const d = new Date(iso); return { date: d.toLocaleDateString("en-CA"), time: d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) }; };
type Result = { error?: string };
const SOON: Bucket[] = ["Late", "Today", "Tomorrow"];

export default function TasksClient({ items, done, today, tz, failed }: { items: TaskItem[]; done: TaskItem[]; today: string; tz: string; failed: boolean }) {
  const router = useRouter();
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [undo, setUndo] = useState<TaskItem | null>(null);
  const [err, setErr] = useState("");
  const [busy, start] = useTransition();
  const [adding, setAdding] = useState(false);
  const [n, setN] = useState({ title: "", date: "", time: "", repeat: "once" as Recurrence, family: false });
  const [edit, setEdit] = useState<{ item: TaskItem; title: string; date: string; time: string; high: boolean; step: string } | null>(null);
  useEffect(() => { setGone(new Set()); }, [items]);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 8000); return () => clearTimeout(t); }, [undo]);

  const run = (f: () => Promise<Result>, ok?: () => void, bad?: () => void) => start(async () => {
    setErr("");
    const r = await f().catch((): Result => ({ error: "offline" }));
    if (r.error) { setErr("That didn’t save. Check your connection and try again."); bad?.(); return; }
    ok?.(); router.refresh();
  });
  const hide = (id: string, on: boolean) => setGone((g) => { const s = new Set(g); if (on) s.add(id); else s.delete(id); return s; });

  const finish = (t: TaskItem) => {
    hide(t.id, true); setUndo(t); setEdit(null);
    run(() => (t.kind === "todo" ? toggleTodo(t.id, true) : t.kind === "reminder" ? completeReminder(t.id) : completeCourseReminder(t.id)), undefined, () => { hide(t.id, false); setUndo(null); });
  };
  const reopen = (t: TaskItem) => { setUndo(null); hide(t.id, false); run(() => (t.kind === "todo" ? toggleTodo(t.id, false) : reopenItem(t.kind, t.id))); };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!n.title.trim()) return;
    // With a time it's a reminder; without one it's just something to do. A repeat or sharing needs a time, so 9 AM stands in.
    const timed = n.time || n.repeat !== "once" || n.family;
    run(() => timed
      ? addReminder({ title: n.title, due_at: new Date(`${n.date || today}T${n.time || "09:00"}`).toISOString(), recurrence: n.repeat, is_household: n.family })
      : addTodo({ title: n.title, due_date: n.date || null }), () => { setN({ title: "", date: "", time: "", repeat: "once", family: false }); setAdding(false); });
  };
  const open = (t: TaskItem) => { const l = t.at ? localInput(t.at) : { date: t.date ?? "", time: "" }; setErr(""); setEdit({ item: t, title: t.title, ...l, high: t.high, step: "" }); };
  const save = () => {
    if (!edit?.title.trim()) return;
    const t = edit.item;
    run(() => t.kind === "todo" ? updateTodo(t.id, { title: edit.title.trim(), due_date: edit.date || null, priority: edit.high ? "high" : t.high ? null : undefined })
      : updateReminder(t.id, { title: edit.title.trim(), ...(edit.date ? { due_at: new Date(`${edit.date}T${edit.time || "09:00"}`).toISOString() } : {}) }), () => setEdit(null));
  };
  const remove = (t: TaskItem) => { if (!confirm(`Delete “${t.title}”?`)) return; hide(t.id, true); run(() => (t.kind === "todo" ? deleteTodo(t.id) : deleteReminder(t.id)), () => setEdit(null), () => hide(t.id, false)); };
  const later = (t: TaskItem) => {
    const d = new Date(); d.setDate(d.getDate() + 1);
    if (t.at) { const o = new Date(t.at); d.setHours(o.getHours(), o.getMinutes(), 0, 0); }
    run(() => (t.kind === "todo" ? updateTodo(t.id, { due_date: d.toLocaleDateString("en-CA") }) : snoozeReminder(t.id, d.toISOString())), () => setEdit(null));
  };
  const steps = (t: TaskItem, l: string[]) => run(() => updateReminder(t.id, { next_steps: l }), () => setEdit((e) => (e ? { ...e, step: "", item: { ...t, steps: l } } : e)));

  const list = sortTasks(items.filter((t) => !gone.has(t.id)));
  const has = (b: Bucket) => list.some((t) => bucketOf(t, today) === b);
  const bucket = (b: Bucket) => {
        const l = list.filter((t) => bucketOf(t, today) === b);
        return l.length > 0 && (
          <section key={b} className="stack" style={{ gap: 8 }}>
            <h2 className="sec-title" style={b === "Late" ? { color: "var(--danger)" } : undefined}>{b}</h2>
            <div className="plain-card rows">
              {l.map((t) => (
                <div key={`${t.kind}${t.id}`}>
                  <div className="line">
                    <button type="button" className="tick" aria-label={`Done: ${t.title}`} onClick={() => finish(t)}><i /></button>
                    <button type="button" className="line-main" aria-expanded={edit?.item.id === t.id} onClick={() => (edit?.item.id === t.id ? setEdit(null) : open(t))}><b>{t.title}</b>{(whenText(t, today, tz) || t.high) && <small>{[t.high ? "Important" : "", whenText(t, today, tz)].filter(Boolean).join(", ")}</small>}</button>
                  </div>
                  {edit?.item.id === t.id && (
                    <div className="stack" style={{ padding: "4px 0 16px" }}>
                      {t.kind === "course_reminder" ? <p className="muted">This comes from your courses. Change it there.</p> : (
                        <>
                          <label className="field-lg field-lg--sm">What<input value={edit.title} maxLength={200} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></label>
                          <div className="two-up">
                            <label className="field-lg field-lg--sm">Day<input type="date" value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} /></label>
                            {t.kind === "reminder" && <label className="field-lg field-lg--sm">Time<input type="time" value={edit.time} onChange={(e) => setEdit({ ...edit, time: e.target.value })} /></label>}
                          </div>
                          {t.kind === "todo" && <label className="check-row"><input type="checkbox" checked={edit.high} onChange={(e) => setEdit({ ...edit, high: e.target.checked })} />Important</label>}
                          {t.note && <p style={{ whiteSpace: "pre-wrap" }}>{t.note}</p>}
                          {t.kind === "reminder" && (
                            <div className="stack" style={{ gap: 8 }}>
                              {edit.item.steps.length > 0 && <div>{edit.item.steps.map((s, i) => <div key={i} className="row-between"><span>{s}</span><button type="button" className="text-btn" aria-label={`Remove ${s}`} disabled={busy} onClick={() => steps(edit.item, edit.item.steps.filter((_, x) => x !== i))}>Remove</button></div>)}</div>}
                              <div className="inline-form"><label className="field-lg field-lg--sm">Next step (optional)<input value={edit.step} maxLength={200} onChange={(e) => setEdit({ ...edit, step: e.target.value })} /></label><button type="button" className="btn2" disabled={busy || !edit.step.trim()} onClick={() => steps(edit.item, [...edit.item.steps, edit.step.trim()])}>Add</button></div>
                            </div>
                          )}
                          <div className="two-up"><button type="button" className="btn2" disabled={busy} onClick={() => later(t)}>Move to tomorrow</button><button type="button" className="btn2 btn2--primary" disabled={busy || !edit.title.trim()} onClick={save}>Save</button></div>
                          <button type="button" className="text-btn text-btn--danger" disabled={busy} onClick={() => remove(t)}>Delete</button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        );
      };

  return (
    <div className="page-pad stack stack--lg">
      {failed && <p className="err" role="alert">Some of your tasks didn’t load. Pull down to try again.</p>}
      {!adding ? <button type="button" className="btn2 btn2--primary" onClick={() => setAdding(true)}>Add a task</button> : (
        <form className="plain-card stack" style={{ padding: 16 }} onSubmit={add}>
          <label className="field-lg field-lg--sm">What<input autoFocus value={n.title} maxLength={200} onChange={(e) => setN({ ...n, title: e.target.value })} /></label>
          <div className="two-up">
            <label className="field-lg field-lg--sm">Day (optional)<input type="date" value={n.date} onChange={(e) => setN({ ...n, date: e.target.value })} /></label>
            <label className="field-lg field-lg--sm">Time (optional)<input type="time" value={n.time} onChange={(e) => setN({ ...n, time: e.target.value })} /></label>
          </div>
          <label className="field-lg field-lg--sm">Repeat<select value={n.repeat} onChange={(e) => setN({ ...n, repeat: e.target.value as Recurrence })}>{REPEAT.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="check-row"><input type="checkbox" checked={n.family} onChange={(e) => setN({ ...n, family: e.target.checked })} />Show it to the family</label>
          <div className="two-up"><button type="button" className="btn2" onClick={() => setAdding(false)}>Cancel</button><button type="submit" className="btn2 btn2--primary" disabled={busy || !n.title.trim()}>{busy ? "Saving…" : "Save"}</button></div>
        </form>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      {!list.length && !failed && <p className="muted">Nothing to do. Enjoy it.</p>}

      <div className="cols"><div className="col">{SOON.some(has) ? SOON.map(bucket) : null}</div><div className="col">
        {BUCKETS.filter((b) => !SOON.includes(b)).map(bucket)}
      {done.length > 0 && (
        <details className="coach"><summary>Finished lately</summary>
          <div className="plain-card">{done.map((t) => <div key={t.id} className="line"><span className="line-main muted">{t.title}</span><button type="button" className="text-btn" disabled={busy} onClick={() => reopen(t)}>Put back</button></div>)}</div>
        </details>
      )}
      </div></div>
      {undo && <div className="undo-bar" role="status"><span>{undo.title} is done</span><button type="button" onClick={() => reopen(undo)}>Undo</button></div>}
    </div>
  );
}
