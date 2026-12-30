"use client";

// Add, look at, change and share one calendar item. The first box takes a whole
// line ("Dentist Tuesday at 3pm") and fills in the rest; anything set by hand wins.

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { itemGoogleLink, parseQuick, REPEATS, whenText, type CalItem, type ItemKind } from "@/lib/calendar-items";
import type { Recurrence } from "@/lib/reminders";
import { completeReminder, toggleTodo } from "@/app/home/actions";
import { deleteItem, saveItem, shareItem, stopSharing } from "../actions";
import ShareLink from "./ShareLink";

const KINDS: [ItemKind, string][] = [["event", "Event"], ["todo", "To-do"], ["reminder", "Reminder"], ["date", "Birthday or date"]];
export type SheetStart = { mode: "new"; date: string; text?: string } | { mode: "item"; item: CalItem; day: string; mine: boolean; person?: string };
type Fields = Partial<Pick<CalItem, "kind" | "date" | "time" | "endDate" | "endTime" | "repeat" | "location" | "notes" | "family">>;
type Result = { error?: string };

export default function CalendarSheet({ start, today, tz, hasFamily, shared, onClose }: { start: SheetStart; today: string; tz: string; hasFamily: boolean; shared: boolean; onClose: () => void }) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const [busy, run] = useTransition();
  const [err, setErr] = useState("");
  const [item, setItem] = useState<CalItem | null>(start.mode === "item" ? start.item : null);
  const [day, setDay] = useState<string | null>(start.mode === "item" ? start.day : null);
  const [form, setForm] = useState(start.mode === "new");
  const [added, setAdded] = useState(false);
  const [text, setText] = useState(start.mode === "new" ? start.text ?? "" : start.item.title);
  const [set, setSet] = useState<Fields>({});
  const [link, setLink] = useState("");
  const [linked, setLinked] = useState(shared);
  const mine = start.mode === "new" || start.mine;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      if (e.key !== "Tab" || !box.current) return;
      const l = [...box.current.querySelectorAll<HTMLElement>("a[href],button:not(:disabled),input,select,textarea,summary")];
      if (e.shiftKey && document.activeElement === l[0]) { e.preventDefault(); l[l.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === l[l.length - 1]) { e.preventDefault(); l[0].focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); before?.focus?.(); };
  }, [onClose]);

  // ── What the form holds: set by hand, else read from the line, else a default ──
  const q = item ? null : parseQuick(text, today);
  const kind = item?.kind ?? set.kind ?? q?.kind ?? "event";
  const timed = kind === "event" || kind === "reminder";
  const pick = <K extends keyof Fields>(k: K, read: Fields[K] | null, dflt: Fields[K] | null) => (k in set ? set[k] : item ? item[k] : read ?? dflt) as NonNullable<Fields[K]> | null;
  const v = {
    title: (q ? q.title : text).trim(),
    date: pick("date", q?.date, start.mode === "new" ? start.date : null) as string | null,
    time: timed ? pick("time", q?.time, null) as string | null : null,
    endTime: kind === "event" ? pick("endTime", q?.endTime, null) as string | null : null,
    endDate: kind === "event" ? pick("endDate", null, null) as string | null : null,
    repeat: (kind === "todo" ? "once" : pick("repeat", q?.repeat, kind === "date" ? "yearly" : "once")) as Recurrence,
    location: (kind === "event" ? pick("location", null, "") ?? "" : "") as string,
    notes: (pick("notes", null, "") ?? "") as string,
    family: !!pick("family", null, false),
  };
  const put = (f: Fields) => { setErr(""); setSet((s) => ({ ...s, ...f })); };

  const go = (f: () => Promise<Result>, ok: () => void) => run(async () => {
    setErr("");
    const r = await f().catch((): Result => ({ error: "That didn’t go through. Check your connection and try again." }));
    if (r.error) return setErr(r.error);
    ok();
  });
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    let saved: CalItem | undefined;
    go(async () => { const r = await saveItem({ ...v, kind, id: item?.id }); saved = r.item; return r; }, () => {
      if (!saved) return;
      setAdded(!item); setItem(saved); setDay(saved.date); setText(saved.title); setSet({}); setForm(false); router.refresh();
    });
  };
  const share = () => item && go(async () => { const r = await shareItem(item.kind, item.id); if (r.url) setLink(r.url); return r; }, () => setLinked(true));
  const unshare = () => item && confirm("Turn off the link? Anyone who has it will no longer see this.") && go(() => stopSharing(item.kind, item.id), () => { setLink(""); setLinked(false); });
  const remove = () => item && confirm(`Delete “${item.title}”?${item.repeat !== "once" ? " This deletes every repeat." : ""}`) && go(() => deleteItem(item.kind, item.id), () => { router.refresh(); onClose(); });
  const finish = () => item && go(() => (item.kind === "todo" ? toggleTodo(item.id, true) : completeReminder(item.id)), () => { router.refresh(); onClose(); });
  const google = item && itemGoogleLink(item);
  const preview: CalItem = { ...v, id: "", kind, tz, time: kind === "reminder" ? v.time ?? "09:00" : v.time };

  return (
    <>
      <div className="ios-sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <div ref={box} className="ios-sheet stack" role="dialog" aria-modal="true" aria-label={form ? (item ? "Change it" : "Add to the calendar") : item?.title}>
        <div className="ios-grabber" />
        {form ? (
          <form className="stack" onSubmit={save}>
            <label className="field-lg field-lg--sm">{item ? "What" : "What’s happening?"}
              <input autoFocus value={text} maxLength={200} autoComplete="off" enterKeyHint="done" placeholder={item ? undefined : "Dentist Tuesday at 3pm"} onChange={(e) => { setErr(""); setText(e.target.value); }} />
            </label>
            {!item && (
              <div className="chip-row" role="group" aria-label="What kind">
                {KINDS.map(([k, l]) => <button type="button" key={k} className="ios-chip" aria-pressed={kind === k} onClick={() => put({ kind: k })}>{l}</button>)}
              </div>
            )}
            {v.title && (v.date || kind === "todo") && <p className="ios-subhead" aria-live="polite"><b>{v.title}</b><br />{whenText(preview, v.date)}</p>}
            {kind === "todo" && q?.time && <p className="ios-footnote muted">A to-do has a day but no time. Pick Reminder to keep the time.</p>}
            <div className="two-up">
              <label className="field-lg field-lg--sm">{kind === "todo" ? "Day (optional)" : "Day"}<input type="date" required={kind !== "todo"} value={v.date ?? ""} onChange={(e) => put({ date: e.target.value || null })} /></label>
              {timed && <label className="field-lg field-lg--sm">{kind === "event" ? "Time (blank is all day)" : "Time"}<input type="time" value={v.time ?? (kind === "reminder" ? "09:00" : "")} onChange={(e) => put({ time: e.target.value || null })} /></label>}
            </div>
            {hasFamily && <label className="check-row"><input type="checkbox" checked={v.family} onChange={(e) => put({ family: e.target.checked })} />Show it to the family</label>}
            <details className="coach" open={!!item || undefined}>
              <summary>{kind === "event" ? "Place, end, repeat, notes" : kind === "todo" ? "Notes" : "Repeat, notes"}</summary>
              <div className="stack" style={{ paddingTop: 8 }}>
                {kind === "event" && <label className="field-lg field-lg--sm">Where<input value={v.location} maxLength={200} onChange={(e) => put({ location: e.target.value })} /></label>}
                {kind === "event" && (v.time
                  ? <label className="field-lg field-lg--sm">Ends at<input type="time" value={v.endTime ?? ""} onChange={(e) => put({ endTime: e.target.value || null })} /></label>
                  : <label className="field-lg field-lg--sm">Last day, if it runs longer<input type="date" min={v.date ?? undefined} value={v.endDate ?? ""} onChange={(e) => put({ endDate: e.target.value || null })} /></label>)}
                {kind !== "todo" && <label className="field-lg field-lg--sm">Repeat<select value={v.repeat} onChange={(e) => put({ repeat: e.target.value as Recurrence })}>{REPEATS.map(([r, l]) => <option key={r} value={r}>{l}</option>)}</select></label>}
                <label className="field-lg field-lg--sm">Notes<textarea rows={3} maxLength={2000} value={v.notes} onChange={(e) => put({ notes: e.target.value })} /></label>
              </div>
            </details>
            {item && item.repeat !== "once" && <p className="ios-footnote muted">Changes apply to every repeat.</p>}
            {err && <p className="err" role="alert">{err}</p>}
            <div className="two-up">
              <button type="button" className="btn2" onClick={() => (item ? (setForm(false), setSet({}), setText(item.title), setErr("")) : onClose())}>Cancel</button>
              <button type="submit" className="btn2 btn2--primary" disabled={busy || !v.title}>{busy ? "Saving…" : item ? "Save" : "Add"}</button>
            </div>
          </form>
        ) : item && (
          <>
            {added && <p className="ios-subhead" role="status">Added to your calendar.</p>}
            <div>
              <h2 className="sec-title" style={{ overflowWrap: "anywhere" }}>{item.title}</h2>
              <p>{whenText(item, day)}</p>
              {item.location && <p><a className="ref-link" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.location)}`} target="_blank" rel="noreferrer">{item.location}</a></p>}
              {item.notes && <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.notes}</p>}
              <p className="ios-footnote muted">{!mine ? `Added by ${start.mode === "item" && start.person ? start.person : "your family"}` : item.family ? "Your family sees this" : "Only you see this"}{linked ? ". A share link is on." : ""}</p>
            </div>
            {mine && (link ? (
              <>
                <ShareLink url={link} title={item.title} text={whenText(item, day)} />
                <p className="ios-footnote muted">Anyone with this link can see the title, time, place and notes, without an account. They can’t see anything else.</p>
                <button type="button" className="text-btn text-btn--start" disabled={busy} onClick={unshare}>Turn off the link</button>
              </>
            ) : <button type="button" className="btn2 btn2--primary" disabled={busy} onClick={share}>{busy ? "One moment…" : linked ? "Show the share link" : "Share with someone"}</button>)}
            {google && <a className="btn2" href={google} target="_blank" rel="noreferrer">Add to Google Calendar now</a>}
            {mine && (
              <div className="two-up">
                <button type="button" className="btn2" onClick={() => { setAdded(false); setForm(true); }}>Change</button>
                {(item.kind === "todo" || item.kind === "reminder") && <button type="button" className="btn2" disabled={busy} onClick={finish}>Mark done</button>}
              </div>
            )}
            {err && <p className="err" role="alert">{err}</p>}
            <div className="row-between">
              <button type="button" className="text-btn" onClick={onClose}>Close</button>
              {mine && <button type="button" className="text-btn text-btn--danger" disabled={busy} onClick={remove}>Delete</button>}
            </div>
          </>
        )}
      </div>
    </>
  );
}
