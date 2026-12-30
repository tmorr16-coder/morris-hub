"use client";

import { useState, useTransition } from "react";
import type { FeedKind } from "@/lib/calendar-store";
import { feedLink, stopFeed } from "../actions";
import ShareLink from "../_components/ShareLink";

export default function FeedLinks({ mine, family }: { mine: string | null; family: string | null }) {
  const [urls, setUrls] = useState<Record<FeedKind, string | null>>({ mine, family });
  const [err, setErr] = useState("");
  const [busy, run] = useTransition();
  const on = (k: FeedKind) => run(async () => { setErr(""); const r = await feedLink(k).catch(() => ({ error: "That didn’t go through. Try again.", url: undefined })); if (r.url) setUrls((u) => ({ ...u, [k]: r.url! })); else setErr(r.error ?? ""); });
  const off = (k: FeedKind) => { if (!confirm("Turn off this link? Calendars that use it will stop updating.")) return; run(async () => { setErr(""); const r = await stopFeed(k).catch(() => ({ error: "That didn’t go through. Try again." })); if (r.error) setErr(r.error); else setUrls((u) => ({ ...u, [k]: null })); }); };
  // Google's own "add calendar" page, filled in. It asks before adding.
  const google = (u: string) => `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(u.replace(/^https?:/, "webcal:"))}`;

  return (
    <div className="page-pad stack stack--lg">
      {err && <p className="err" role="alert">{err}</p>}
      <section className="stack">
        <h2 className="sec-title">See it in your Google Calendar</h2>
        <p>Set this up once and what you add here shows up in Google on its own. Google decides how often to check, and it can take up to a day. For something you need there right away, open it and tap “Add to Google Calendar now”.</p>
        {urls.mine ? (
          <>
            <a className="btn2 btn2--primary" href={google(urls.mine)} target="_blank" rel="noreferrer">Open Google to add it</a>
            <p className="ios-footnote muted">If Google doesn’t ask to add it, open <a className="ref-link" href="https://calendar.google.com/calendar/r/settings/addbyurl" target="_blank" rel="noreferrer">Add calendar from URL</a> on a computer and paste this link.</p>
            <ShareLink url={urls.mine} title="My calendar" />
            <button type="button" className="text-btn text-btn--start" disabled={busy} onClick={() => off("mine")}>Turn off this link</button>
          </>
        ) : <button type="button" className="btn2 btn2--primary" disabled={busy} onClick={() => on("mine")}>Set it up</button>}
        <p className="ios-footnote muted">Keep this link to yourself: it shows everything you’ve added. Health and money reminders are left out.</p>
      </section>
      <section className="stack">
        <h2 className="sec-title">Let others follow the family calendar</h2>
        <p>Grandparents, a sitter or anyone else can see it in their own calendar app, with no account here. They only get what you added and marked “Show it to the family”, and they can’t change anything.</p>
        {urls.family ? (
          <>
            <ShareLink url={urls.family} title="Morris Family calendar" text="Add this link to your calendar app to follow our family calendar." />
            <button type="button" className="text-btn text-btn--start" disabled={busy} onClick={() => off("family")}>Turn off this link</button>
          </>
        ) : <button type="button" className="btn2" disabled={busy} onClick={() => on("family")}>Make a link</button>}
      </section>
    </div>
  );
}
