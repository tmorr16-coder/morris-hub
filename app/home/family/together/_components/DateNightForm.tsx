"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addReminder } from "@/app/home/actions";
import { yelpSearch } from "@/lib/date-nights";
import { googleAddLink } from "@/lib/google-add";

const IDEAS = [["Dinner", "Restaurants"], ["Dessert", "Desserts"], ["Live music", "Live music"], ["Movie", "Movie theaters"], ["Bowling", "Bowling"], ["Night at home", ""]] as const;

export default function DateNightForm({ nights, today, initial, adults, hasKids }: {
  nights: { date: string; label: string }[]; today: string; initial: string; adults: { id: string; label: string }[]; hasKids: boolean;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [date, setDate] = useState(initial);
  const [time, setTime] = useState("18:30");
  const [idea, setIdea] = useState<string>("Dinner");
  const [place, setPlace] = useState("");
  const [near, setNear] = useState("");
  const [withId, setWithId] = useState("");
  const [sitter, setSitter] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean; google?: string } | null>(null);
  const what = IDEAS.find(([l]) => l === idea)?.[1] ?? "";

  const save = () => start(async () => {
    setMsg(null);
    const at = new Date(`${date}T${time}`);
    if (!date || !time || isNaN(at.getTime())) return setMsg({ text: "Pick a day and a time.", bad: true });
    if (at.getTime() < Date.now()) return setMsg({ text: "That time has already passed.", bad: true });
    const res = await addReminder({ title: `Date night: ${place.trim() || idea}`, due_at: at.toISOString(), category: "appointment", source_app: "hub", assigned_to: withId || null });
    if (res.error) return setMsg({ text: "That didn’t save. Try again.", bad: true });
    let extra = "";
    if (sitter) {
      // Three days ahead at 9 AM, or an hour from now when the date is sooner.
      const ask = new Date(at); ask.setDate(ask.getDate() - 3); ask.setHours(9, 0, 0, 0);
      const r = await addReminder({ title: "Book a sitter for date night", due_at: new Date(Math.max(ask.getTime(), Date.now() + 3_600_000)).toISOString(), category: "personal", source_app: "hub" });
      extra = r.error ? " The sitter reminder didn’t save, so add that one yourself." : " You’ll get a reminder to book a sitter.";
    }
    setMsg({ text: `It’s on your calendar here.${extra}`, google: googleAddLink({ title: `Date night: ${place.trim() || idea}`, date, time, minutes: 150, location: place.trim() }) }); setPlace(""); setSitter(false);
    router.refresh();
  });

  return (
    <section className="stack">
      <h2 className="sec-title">Plan a date night</h2>
      <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 8 }}>
        <legend className="ios-subhead muted" style={{ padding: 0, marginBottom: 8 }}>{nights.length ? "Free Friday and Saturday evenings" : "No Friday or Saturday evening is free in the next four weeks."}</legend>
        <div className="chip-row">{nights.map((n) => <button type="button" key={n.date} className="ios-chip" aria-pressed={date === n.date} onClick={() => setDate(n.date)}>{n.label}</button>)}</div>
      </fieldset>
      <div className="two-up">
        <label className="field-lg field-lg--sm">Day<input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="field-lg field-lg--sm">Time<input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
      </div>
      <div className="chip-row" role="group" aria-label="What kind of evening">{IDEAS.map(([l]) => <button type="button" key={l} className="ios-chip" aria-pressed={idea === l} onClick={() => setIdea(l)}>{l}</button>)}</div>
      {what && (
        <div className="inline-form">
          <label className="field-lg field-lg--sm">Find a place near<input value={near} onChange={(e) => setNear(e.target.value)} placeholder="City or ZIP" autoComplete="postal-code" /></label>
          <a className="btn2" href={yelpSearch(what, near)} target="_blank" rel="noreferrer">Search Yelp</a>
        </div>
      )}
      <label className="field-lg field-lg--sm">Where{what ? "" : " or what"} (optional)<input value={place} onChange={(e) => setPlace(e.target.value)} maxLength={80} /></label>
      {adults.length > 0 && (
        <label className="field-lg field-lg--sm">Also show it to
          <select value={withId} onChange={(e) => setWithId(e.target.value)}><option value="">Only me</option>{adults.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select>
        </label>
      )}
      {hasKids && <label style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 44 }}><input type="checkbox" checked={sitter} onChange={(e) => setSitter(e.target.checked)} style={{ width: 22, height: 22 }} />Remind me to book a sitter</label>}
      <button type="button" className="btn2 btn2--primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Add to calendar"}</button>
      {msg && <p className={msg.bad ? "err" : "ios-subhead"} role="status">{msg.text}</p>}
      {msg?.google && <a className="btn2" href={msg.google} target="_blank" rel="noreferrer">Add it to Google Calendar too</a>}
    </section>
  );
}
