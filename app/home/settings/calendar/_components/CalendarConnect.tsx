"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Segmented } from "@/components/ios";
import { connectCalendar, disconnectCalendar } from "../actions";

type From = "google" | "outlook";

export default function CalendarConnect({ list }: { list: { id: string; name: string; problem: string | null }[] }) {
  const router = useRouter();
  const [from, setFrom] = useState<From>("google");
  const [url, setUrl] = useState("");
  const [called, setCalled] = useState("");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean; settings?: string } | null>(null);
  const [busy, start] = useTransition();
  const add = (e: React.FormEvent) => { e.preventDefault(); start(async () => {
    setMsg(null);
    const r = await connectCalendar(url, called).catch(() => ({ error: "That didn’t save. Check your connection and try again." }) as Awaited<ReturnType<typeof connectCalendar>>);
    if (r.error) { if (r.settings) setUrl(""); return setMsg({ text: r.error, bad: true, settings: r.settings }); }
    setUrl(""); setCalled(""); setMsg({ text: `${r.name} is connected. ${r.upcoming ? `${r.upcoming} event${r.upcoming === 1 ? "" : "s"} in the next 30 days.` : "Nothing on it in the next 30 days."}` });
    router.refresh();
  }); };
  const remove = (id: string, name: string) => { if (!confirm(`Stop showing ${name}? Nothing changes in the calendar itself.`)) return; start(async () => { const r = await disconnectCalendar(id); setMsg(r.error ? { text: r.error, bad: true } : { text: `${name} is no longer shown.` }); router.refresh(); }); };

  return (
    <div className="page-pad stack stack--lg">
      <p>Events from your Google and Outlook calendars show on Today and Family, and count when the app looks for a free evening.</p>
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
        <Segmented<From> options={[{ value: "google", label: "Google" }, { value: "outlook", label: "Outlook" }]} value={from} onChange={(v) => { setFrom(v); setMsg(null); }} ariaLabel="Where the calendar is" style={{ margin: 0 }} />
        <ol className="stack" style={{ gap: 8, paddingLeft: 22, listStyle: "decimal" }}>
          {from === "google" ? <>
            <li>On a computer, open <a className="ref-link" href="https://calendar.google.com/calendar/r/settings" target="_blank" rel="noreferrer">Google Calendar settings</a>.</li>
            <li>On the left, pick the calendar you want.</li>
            <li>Scroll to “Integrate calendar” and copy the “Secret address in iCal format”. The “shareable link” higher up won’t work for a private calendar.</li>
            <li>Paste it here.</li>
          </> : <>
            <li>On a computer, open Outlook’s calendar: <a className="ref-link" href="https://outlook.live.com/calendar/" target="_blank" rel="noreferrer">personal account</a> or <a className="ref-link" href="https://outlook.office.com/calendar/" target="_blank" rel="noreferrer">work or school account</a>.</li>
            <li>Open Settings (the gear), then “Calendar”, then “Shared calendars”.</li>
            <li>Under “Publish a calendar”, pick the calendar, choose “Can view all details”, and select “Publish”.</li>
            <li>Copy the ICS link, not the HTML one, and paste it here.</li>
          </>}
        </ol>
        {from === "outlook" && <p>No “Publish a calendar” on a work or school account? The organization has turned it off, and only its IT team can allow it.</p>}
        <label className="field-lg field-lg--sm">{from === "google" ? "Secret address" : "ICS link"}
          <input type="password" value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" autoCorrect="off" spellCheck={false} placeholder={from === "google" ? "https://calendar.google.com/calendar/ical/…" : "https://outlook…/calendar.ics"} />
        </label>
        <label className="field-lg field-lg--sm">Name (optional)
          <input value={called} onChange={(e) => setCalled(e.target.value)} maxLength={60} autoComplete="off" placeholder={from === "google" ? "Family" : "Work"} />
        </label>
        <button type="submit" className="btn2 btn2--primary" disabled={busy || !url.trim()}>{busy ? "Checking…" : "Connect"}</button>
        {msg && <p className={msg.bad ? "err" : undefined} role="status">{msg.text}</p>}
        {msg?.settings && <p>On a computer, <a className="ref-link" href={msg.settings} target="_blank" rel="noreferrer">open this calendar’s settings</a>, scroll to “Integrate calendar”, copy the “Secret address in iCal format” and paste it above.</p>}
        <p className="ios-footnote muted">Treat this address like a password: anyone who has it can read the calendar. It’s stored encrypted and never shown again. The app can read your calendar but can’t change it. {from === "google" ? "You can reset the address in Google at any time." : "To turn the link off, select “Unpublish” in Outlook."}</p>
      </form>
      <Link className="text-btn text-btn--start" href="/home/family/calendar">Open the family calendar</Link>
    </div>
  );
}
