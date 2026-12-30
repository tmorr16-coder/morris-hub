"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { connectCalendar, disconnectCalendar } from "../actions";

export default function CalendarConnect({ list }: { list: { id: string; name: string; problem: string | null }[] }) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean; settings?: string } | null>(null);
  const [busy, start] = useTransition();
  const add = (e: React.FormEvent) => { e.preventDefault(); start(async () => {
    setMsg(null);
    const r = await connectCalendar(url).catch(() => ({ error: "That didn’t save. Check your connection and try again." }) as Awaited<ReturnType<typeof connectCalendar>>);
    if (r.error) { if (r.settings) setUrl(""); return setMsg({ text: r.error, bad: true, settings: r.settings }); }
    setUrl(""); setMsg({ text: `${r.name} is connected. ${r.upcoming ? `${r.upcoming} event${r.upcoming === 1 ? "" : "s"} in the next 30 days.` : "Nothing on it in the next 30 days."}` });
    router.refresh();
  }); };
  const remove = (id: string, name: string) => { if (!confirm(`Stop showing ${name}? Nothing changes in Google.`)) return; start(async () => { const r = await disconnectCalendar(id); setMsg(r.error ? { text: r.error, bad: true } : { text: `${name} is no longer shown.` }); router.refresh(); }); };

  return (
    <div className="page-pad stack stack--lg">
      <p>Events from your Google calendars show on Today and Family, and count when the app looks for a free evening.</p>
      {list.length > 0 && (
        <div className="plain-card">
          {list.map((c) => (
            <div key={c.id} className="line">
              <span className="line-main"><b>{c.name}</b><small style={c.problem ? { color: "var(--danger)" } : undefined}>{c.problem ?? "Connected"}</small></span>
              <button type="button" className="text-btn" disabled={busy} onClick={() => remove(c.id, c.name)}>Remove</button>
            </div>
          ))}
        </div>
      )}
      <form className="stack" onSubmit={add}>
        <h2 className="sec-title">{list.length ? "Add another calendar" : "Connect a calendar"}</h2>
        <ol className="stack" style={{ gap: 8, paddingLeft: 22, listStyle: "decimal" }}>
          <li>On a computer, open <a className="ref-link" href="https://calendar.google.com/calendar/r/settings" target="_blank" rel="noreferrer">Google Calendar settings</a>.</li>
          <li>On the left, pick the calendar you want.</li>
          <li>Scroll to “Integrate calendar” and copy the “Secret address in iCal format”. The “shareable link” higher up won’t work for a private calendar.</li>
          <li>Paste it here.</li>
        </ol>
        <label className="field-lg field-lg--sm">Secret address
          <input type="password" value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" autoCorrect="off" spellCheck={false} placeholder="https://calendar.google.com/calendar/ical/…" />
        </label>
        <button type="submit" className="btn2 btn2--primary" disabled={busy || !url.trim()}>{busy ? "Checking…" : "Connect"}</button>
        {msg && <p className={msg.bad ? "err" : undefined} role="status">{msg.text}</p>}
        {msg?.settings && <p>On a computer, <a className="ref-link" href={msg.settings} target="_blank" rel="noreferrer">open this calendar’s settings</a>, scroll to “Integrate calendar”, copy the “Secret address in iCal format” and paste it above.</p>}
        <p className="ios-footnote muted">Treat this address like a password: anyone who has it can read the calendar. It’s stored encrypted and never shown again. The app can read your calendar but can’t change it. You can reset the address in Google at any time.</p>
      </form>
      <Link className="text-btn text-btn--start" href="/home/family/calendar">Open the family calendar</Link>
    </div>
  );
}
