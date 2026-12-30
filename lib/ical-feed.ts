// Reading a calendar's private iCal address. Pure apart from the parser, so
// repeats, moved occurrences and time zones can be tested on real files.
import ICAL from "ical.js";

export interface FeedEvent { id: string; title: string; date: string; /** HH:MM local, or null for all day. */ time: string | null; location: string | null }

/** Google's "secret address in iCal format", and nothing else. */
export function googleFeedUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim().replace(/^webcal:/i, "https:")); } catch { return null; }
  return u.protocol === "https:" && u.hostname === "calendar.google.com" && /^\/calendar\/ical\/[^/]+\/(private-[0-9a-f]+|public)\/(basic|full)\.ics$/i.test(u.pathname) ? `https://calendar.google.com${u.pathname}` : null;
}

// Where Microsoft serves published calendars: personal accounts, then work and school.
const OUTLOOK_HOSTS = new Set(["outlook.live.com", "outlook.office365.com", "outlook.office.com", "outlook.cloud.microsoft"]);
export const isOutlookHost = (u: URL) => u.protocol === "https:" && !u.port && OUTLOOK_HOSTS.has(u.hostname);

/** The ICS link Outlook gives when a calendar is published, and nothing else. */
export function outlookFeedUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim().replace(/^webcals?:/i, "https:")); } catch { return null; }
  return isOutlookHost(u) && /^\/(owa\/)?calendar\/([\w.@%~+=-]+\/){2,5}(reach)?calendar\.ics$/i.test(u.pathname) ? `https://${u.hostname}${u.pathname}` : null;
}

/** Any other Outlook link: the web page version of a published calendar, or Outlook itself. */
export function isOtherOutlookLink(raw: string): boolean {
  try { return isOutlookHost(new URL(raw.trim())) && !outlookFeedUrl(raw); } catch { return false; }
}

export type FeedSource = "Google" | "Outlook";
/** An address the app may read, and whose it is. */
export function feedUrl(raw: string): { url: string; source: FeedSource } | null {
  const google = googleFeedUrl(raw), outlook = google ? null : outlookFeedUrl(raw);
  return google ? { url: google, source: "Google" } : outlook ? { url: outlook, source: "Outlook" } : null;
}

/**
 * What to call a calendar. Outlook names nearly every one "Calendar", so two of
 * them need telling apart.
 */
export function feedName(asked: string, own: string | null, source: FeedSource, taken: string[]): string {
  const given = asked.trim() || own?.trim() || "";
  const base = (!given || /^calendar$/i.test(given) ? `${source} ${source === "Google" ? "C" : "c"}alendar` : given).slice(0, 76);
  const used = new Set(taken.map((t) => t.toLowerCase()));
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} ${n}`;
  return name;
}

/**
 * Which calendar a Google share, embed or settings link is about. These links
 * only name a calendar. They open it to people it's shared with, not to an app.
 */
export function sharedCalendarId(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== "https:" || u.hostname !== "calendar.google.com") return null;
  const named = u.searchParams.get("cid") ?? u.searchParams.get("src") ?? u.pathname.match(/\/settings\/calendar\/([\w+=-]+)\/?$/)?.[1];
  if (!named) return null;
  // A "+" in a query arrives as a space. The id is written plainly or in base64.
  const text = named.trim().replace(/ /g, "+");
  let id = text;
  if (!text.includes("@")) { try { id = atob(text.replace(/-/g, "+").replace(/_/g, "/")); } catch { return null; } }
  return /^[\w.+#%-]+@[a-z0-9.-]+$/i.test(id) ? id : null;
}

/** The feed Google serves only if the owner made the calendar public. */
export const publicFeedUrl = (id: string) => `https://calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics`;

/** That calendar's own page in Google's settings, where its secret address is. */
export const calendarSettingsUrl = (id: string) => `https://calendar.google.com/calendar/r/settings/calendar/${btoa(id).replace(/=+$/, "")}`;

const MAX = 2000;

/** Events touching [from, to] (local dates), repeats included. */
export function parseFeed(text: string, from: string, to: string, tz: string): { name: string | null; events: FeedEvent[] } {
  const root = new ICAL.Component(ICAL.parse(text));
  // Times name their zone; the file says what each name means.
  for (const z of root.getAllSubcomponents("vtimezone")) { const t = new ICAL.Timezone(z); if (!ICAL.TimezoneService.has(t.tzid)) ICAL.TimezoneService.register(t); }
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz });
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const all = root.getAllSubcomponents("vevent");
  // An occurrence moved or edited on its own is a separate entry with the same id.
  const moved = new Map<string, ICAL.Component[]>();
  for (const v of all) if (v.hasProperty("recurrence-id")) { const id = String(v.getFirstPropertyValue("uid")); moved.set(id, [...(moved.get(id) ?? []), v]); }
  const start = ICAL.Time.fromDateString(from), stop = new Date(`${to}T23:59:59Z`).getTime() + 86_400_000;
  start.adjust(-1, 0, 0, 0);
  const out: FeedEvent[] = [];

  const add = (e: ICAL.Event, s: ICAL.Time, end: ICAL.Time | null, n: string) => {
    if (String(e.component.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED") return;
    const base = { title: (e.summary || "Busy").trim(), location: e.location?.trim() || null };
    if (s.isDate) {
      // All-day events end the morning after; show each day they cover.
      const last = end && end.compare(s) > 0 ? end.clone() : s.clone(); if (end && end.compare(s) > 0) last.adjust(-1, 0, 0, 0);
      for (const d = s.clone(); d.compare(last) <= 0 && out.length < MAX; d.adjust(1, 0, 0, 0)) {
        const date = d.toString().slice(0, 10);
        if (date >= from && date <= to) out.push({ ...base, id: `${n}:${date}`, date, time: null });
      }
      return;
    }
    const js = s.toJSDate(), date = day.format(js);
    if (date >= from && date <= to) out.push({ ...base, id: n, date, time: clock.format(js) });
  };

  for (const v of all) {
    if (out.length >= MAX) break;
    if (v.hasProperty("recurrence-id") && all.some((x) => x !== v && !x.hasProperty("recurrence-id") && x.getFirstPropertyValue("uid") === v.getFirstPropertyValue("uid"))) continue;
    try {
      const uid = String(v.getFirstPropertyValue("uid"));
      const e = new ICAL.Event(v, { exceptions: v.hasProperty("recurrence-id") ? [] : moved.get(uid) ?? [] });
      if (!e.isRecurring()) { add(e, e.startDate, e.endDate, uid); continue; }
      const it = e.iterator();
      for (let i = 0, t = it.next(); t && i < 20_000 && out.length < MAX; i++, t = it.next()) {
        if (t.toJSDate().getTime() > stop) break;
        if (t.compare(start) < 0 && !moved.has(uid) && (e.duration?.toSeconds() ?? 0) < 86_400) continue;
        const o = e.getOccurrenceDetails(t);
        add(o.item, o.startDate, o.endDate, `${uid}:${t.toString()}`);
      }
    } catch { /* one malformed event doesn't lose the calendar */ }
  }
  const name = root.getFirstPropertyValue("x-wr-calname");
  return { name: name ? String(name) : null, events: out.sort((a, b) => `${a.date}${a.time ?? ""}`.localeCompare(`${b.date}${b.time ?? ""}`)) };
}
