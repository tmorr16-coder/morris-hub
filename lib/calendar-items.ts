// One calendar item, whatever it is: an event, a special date, a to-do or a
// reminder. Repeats, wording, calendar files and reading "Dentist Tue 3pm".
// Pure, so all of it can be tested.
import { clockLabel, minsOfClock } from "./day-brief";
import { googleAddLink } from "./google-add";
import type { Recurrence } from "./reminders";

export type ItemKind = "event" | "date" | "todo" | "reminder";
export interface CalItem {
  kind: ItemKind; id: string; title: string;
  /** Local day in `tz`; only a to-do can go without. */ date: string | null;
  endDate: string | null;
  /** HH:MM in `tz`; null is all day. */ time: string | null;
  endTime: string | null;
  tz: string; repeat: Recurrence; location: string; notes: string; family: boolean;
}

export const REPEATS: [Recurrence, string][] = [["once", "Doesn’t repeat"], ["daily", "Every day"], ["weekly", "Every week"], ["biweekly", "Every 2 weeks"], ["monthly", "Every month"], ["quarterly", "Every 3 months"], ["yearly", "Every year"]];
/** Where the row lives. Special dates are events that repeat. */
export const shareKind = (k: ItemKind): "event" | "todo" | "reminder" => (k === "date" ? "event" : k);

const DAY = 86_400_000;
const utc = (d: string) => new Date(`${d}T00:00:00Z`).getTime();
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => iso(utc(d) + n * DAY);
export const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(utc(s)) && iso(utc(s)) === s;
export const isClock = (s: unknown): s is string => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

/** The instant a wall-clock time stands for in a zone. */
export function zonedIso(date: string, time: string, tz: string): string {
  const want = new Date(`${date}T${time}:00Z`).getTime();
  const off = (at: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - at;
  };
  const first = want - off(want);
  return new Date(want - off(first)).toISOString();
}
export function wallClock(at: string, tz: string): { date: string; time: string } {
  const d = new Date(at);
  return { date: new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d), time: new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d) };
}

const STEP: Record<Recurrence, { days?: number; months?: number }> = { once: {}, daily: { days: 1 }, weekly: { days: 7 }, biweekly: { days: 14 }, monthly: { months: 1 }, quarterly: { months: 3 }, yearly: { months: 12 } };
/** The 31st, or Feb 29, falls on the last day of a shorter month. */
function addMonths(d: string, n: number): string {
  const [y, m, day] = d.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return iso(Date.UTC(y, m - 1 + n, Math.min(day, last)));
}

/** Start days of every occurrence that touches [from, to]. */
export function occurrences(e: Pick<CalItem, "date" | "endDate" | "repeat">, from: string, to: string): string[] {
  if (!e.date) return [];
  const len = e.endDate ? Math.max(0, Math.round((utc(e.endDate) - utc(e.date)) / DAY)) : 0;
  const first = addDays(from, -len), out: string[] = [], s = STEP[e.repeat];
  const at = (i: number) => (s.days ? addDays(e.date!, i * s.days) : s.months ? addMonths(e.date!, i * s.months) : e.date!);
  if (!s.days && !s.months) return e.date >= first && e.date <= to ? [e.date] : [];
  const gap = (utc(first) - utc(e.date)) / DAY;
  for (let i = Math.max(0, Math.floor(gap / (s.days ?? s.months! * 31)) - 1); ; i++) {
    const d = at(i);
    if (d > to) return out;
    if (d >= first) out.push(d);
  }
}
/** The next time it happens, or the last known day once it's over. */
export function nextDay(e: Pick<CalItem, "date" | "endDate" | "repeat">, today: string): string | null {
  return e.repeat === "once" ? e.date : occurrences({ ...e, endDate: null }, today, addDays(today, 370))[0] ?? e.date;
}

const dayText = (d: string, year = true) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
export const clock = (t: string) => clockLabel(minsOfClock(t));

/** "Tue, Jan 5, 2027, 3:00 PM to 4:00 PM, every week". `day` picks one occurrence. */
export function whenText(e: CalItem, day: string | null = e.date, zone = false): string {
  if (!day) return "No date";
  const end = e.endDate && e.date && e.endDate > e.date ? addDays(day, Math.round((utc(e.endDate) - utc(e.date)) / DAY)) : null;
  const z = zone && e.time ? ` ${new Intl.DateTimeFormat("en-US", { timeZone: e.tz, timeZoneName: "short" }).formatToParts(new Date(zonedIso(day, e.time, e.tz))).find((p) => p.type === "timeZoneName")?.value ?? ""}` : "";
  return [
    `${e.kind === "todo" ? "Due " : ""}${dayText(day)}${end ? ` to ${dayText(end)}` : ""}`,
    e.time ? `${clock(e.time)}${e.endTime ? ` to ${clock(e.endTime)}` : ""}${z}` : "",
    e.repeat !== "once" ? REPEATS.find(([r]) => r === e.repeat)![1].toLowerCase() : "",
  ].filter(Boolean).join(", ");
}

// ── Handing it to another calendar ──────────────────────────────────────────

export function rrule(e: Pick<CalItem, "date" | "repeat">): string | null {
  if (e.repeat === "once" || !e.date) return null;
  const day = Number(e.date.slice(8));
  // The same last-day-of-the-month rule the app uses.
  const late = (max: number) => (max === 31 ? ";BYMONTHDAY=-1" : `;BYMONTHDAY=${[28, 29, 30].filter((x) => x <= max).join(",")};BYSETPOS=-1`);
  switch (e.repeat) {
    case "daily": return "FREQ=DAILY";
    case "weekly": return "FREQ=WEEKLY";
    case "biweekly": return "FREQ=WEEKLY;INTERVAL=2";
    case "monthly": return `FREQ=MONTHLY${day > 28 ? late(day) : ""}`;
    case "quarterly": return `FREQ=MONTHLY;INTERVAL=3${day > 28 ? late(day) : ""}`;
    case "yearly": return `FREQ=YEARLY${e.date.slice(5) === "02-29" ? `;BYMONTH=2${late(31)}` : ""}`;
  }
}
/** Minutes long; an end before the start is the next morning. */
export function minutesLong(e: Pick<CalItem, "kind" | "time" | "endTime">): number {
  if (!e.time || !e.endTime) return e.kind === "reminder" ? 15 : 60;
  const n = minsOfClock(e.endTime) - minsOfClock(e.time);
  return n > 0 ? n : n + 1440;
}
export function itemGoogleLink(e: CalItem): string | null {
  return e.date && googleAddLink({ title: e.title, date: e.date, time: e.time, endDate: e.endDate, minutes: minutesLong(e), location: e.location, details: e.notes, tz: e.tz, rrule: rrule(e) });
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/[,;]/g, "\\$&");
/** Lines are at most 75 bytes, and never split inside a character. */
function fold(line: string): string {
  let out = "", n = 0;
  for (const ch of line) { const b = new TextEncoder().encode(ch).length; if (n + b > 74) { out += "\r\n "; n = 1; } out += ch; n += b; }
  return out;
}
const pack = (s: string) => s.replace(/[-:]/g, "");
const offset = (min: number) => `${min < 0 ? "-" : "+"}${String(Math.floor(Math.abs(min) / 60)).padStart(2, "0")}${String(Math.abs(min) % 60).padStart(2, "0")}`;
/** The zone's rules, for US zones: a repeating 7 PM has to stay 7 PM after the clocks change. */
function vtimezone(tz: string, year: number): string[] {
  const off = (m: string) => (utc(`${year}-${m}-15`) + 12 * 3_600_000 - new Date(zonedIso(`${year}-${m}-15`, "12:00", tz)).getTime()) / 60_000;
  const std = offset(off("01")), dst = offset(off("07"));
  return ["BEGIN:VTIMEZONE", `TZID:${tz}`, "BEGIN:STANDARD", "DTSTART:20071104T020000", ...(std !== dst ? ["RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU"] : []), `TZOFFSETFROM:${dst}`, `TZOFFSETTO:${std}`, "END:STANDARD",
    ...(std !== dst ? ["BEGIN:DAYLIGHT", "DTSTART:20070311T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU", `TZOFFSETFROM:${std}`, `TZOFFSETTO:${dst}`, "END:DAYLIGHT"] : []), "END:VTIMEZONE"];
}
const stamp = (d: Date) => `${pack(d.toISOString().slice(0, 19))}Z`;
function vevent(e: CalItem, now: Date): string[] {
  if (!e.date) return [];
  const rule = rrule(e), lines = ["BEGIN:VEVENT", `UID:${shareKind(e.kind)}-${e.id}@morrisai.family`, `DTSTAMP:${stamp(now)}`];
  if (!e.time) lines.push(`DTSTART;VALUE=DATE:${pack(e.date)}`, `DTEND;VALUE=DATE:${pack(addDays(e.endDate ?? e.date, 1))}`, "TRANSP:TRANSPARENT");
  else if (rule) {
    const end = new Date(new Date(`${e.date}T${e.time}:00Z`).getTime() + minutesLong(e) * 60_000).toISOString().slice(0, 19);
    lines.push(`DTSTART;TZID=${e.tz}:${pack(`${e.date}T${e.time}:00`)}`, `DTEND;TZID=${e.tz}:${pack(end)}`);
  } else {
    const s = new Date(zonedIso(e.date, e.time, e.tz));
    lines.push(`DTSTART:${stamp(s)}`, `DTEND:${stamp(new Date(s.getTime() + minutesLong(e) * 60_000))}`);
  }
  if (rule) lines.push(`RRULE:${rule}`);
  lines.push(`SUMMARY:${esc(e.title)}`);
  if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
  if (e.notes) lines.push(`DESCRIPTION:${esc(e.notes)}`);
  if (e.kind === "reminder") lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(e.title)}`, "TRIGGER:PT0M", "END:VALARM");
  return [...lines, "END:VEVENT"];
}
/** A file any calendar app can open. With a name, it's a calendar to subscribe to. */
export function icsFile(items: CalItem[], name?: string, now = new Date()): string {
  const zones = new Map<string, number>();
  for (const e of items) if (e.date && e.time && e.repeat !== "once") zones.set(e.tz, Number(e.date.slice(0, 4)));
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Morris AI Family//Calendar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    ...(name ? [`X-WR-CALNAME:${esc(name)}`, "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"] : []),
    ...[...zones].flatMap(([tz, y]) => vtimezone(tz, y)), ...items.flatMap((e) => vevent(e, now)), "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}

// ── Reading what was typed ──────────────────────────────────────────────────

export interface Quick { title: string; kind: ItemKind | null; date: string | null; time: string | null; endTime: string | null; repeat: Recurrence | null }
const WD = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MO = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const FULL = "sunday|monday|tuesday|wednesday|thursday|friday|saturday", ANY = `${FULL}|sun|mon|tues?|wed|thur?s?|fri|sat`;
// A short word like "sun" or a bare "1/2" only counts where a date would sit.
const EDGE = "(?=\\s*$|\\s+(?:at|from|by|every|\\d))";

/** Pulls the day, time and repeat out of a line, and leaves the rest as the title. */
export function parseQuick(raw: string, today: string): Quick {
  let s = ` ${raw.replace(/\s+/g, " ").trim()} `;
  const out: Quick = { title: "", kind: null, date: null, time: null, endTime: null, repeat: null };
  const take = (re: RegExp, f: (m: RegExpMatchArray) => boolean | void) => { const m = s.match(re); if (m && f(m) !== false) { s = `${s.slice(0, m.index)} ${s.slice(m.index! + m[0].length)}`; return true; } return false; };
  const wday = (w: string) => WD.findIndex((d) => d.startsWith(w.slice(0, 3).toLowerCase()));
  const next = (w: string, skip = false) => { const now = new Date(`${today}T00:00:00Z`).getUTCDay(); const n = (wday(w) - now + 7) % 7; return addDays(today, n + (skip && now + n < 7 ? 7 : 0)); };
  const md = (m: number, d: number, y?: string): string | null => {
    const mk = (yr: number) => { const x = `${yr}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`; return isDay(x) ? x : null; };
    if (y) return mk(y.length === 2 ? 2000 + +y : +y);
    for (let yr = +today.slice(0, 4), i = 0; i < 8; i++) { const x = mk(yr + i); if (x && x >= today) return x; }
    return null;
  };
  const set = (d: string | null) => { if (!d) return false; out.date = d; return true; };

  take(/^ (?:please )?remind me (?:to |about |that )?/i, () => { out.kind = "reminder"; });
  if (!out.kind) take(/^ (?:to-?do|task):? /i, () => { out.kind = "todo"; });
  if (!out.kind && /\b(birthday|anniversary)\b/i.test(s)) out.kind = "date";

  if (!take(new RegExp(`\\bevery (other )?(${ANY})\\b`, "i"), (m) => { out.repeat = m[1] ? "biweekly" : "weekly"; out.date = next(m[2]); }))
    for (const [re, r] of [[/\b(?:every day|daily)\b/i, "daily"], [/\b(?:every (?:other week|2 weeks|two weeks)|biweekly)\b/i, "biweekly"], [/\b(?:every week|weekly)\b/i, "weekly"], [/\b(?:every (?:3|three) months|quarterly)\b/i, "quarterly"], [/\b(?:every month|monthly)\b/i, "monthly"], [/\b(?:every year|yearly|annually)\b/i, "yearly"]] as [RegExp, Recurrence][])
      if (take(re, () => { out.repeat = r; })) break;

  if (!out.date) {
    const on = "(?:\\b(?:on|by|due) )?";
    void (take(new RegExp(`${on}\\b${MONTH} (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?\\b(?!:|\\s?[ap]\\.?m)`, "i"), (m) => set(md(MO.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2], m[3])))
      || take(new RegExp(`${on}\\b(?:the )?(\\d{1,2})(?:st|nd|rd|th)? (?:of )?${MONTH}(?:,? (\\d{4}))?(?= )`, "i"), (m) => set(md(MO.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1], m[3])))
      || take(new RegExp(`(?:\\b(?:on|by|due) (\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?\\b|\\b(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?${EDGE})`, "i"), (m) => set(md(+(m[1] ?? m[4]), +(m[2] ?? m[5]), m[3] ?? m[6])))
      || take(/\bin (\d{1,3}|a|one|two|three) (day|week|month)s?\b/i, (m) => { const n = { a: 1, one: 1, two: 2, three: 3 }[m[1].toLowerCase()] ?? +m[1]; const u = m[2].toLowerCase(); return set(u === "month" ? addMonths(today, n) : addDays(today, n * (u === "week" ? 7 : 1))); })
      || take(new RegExp(`${on}\\b(?:tomorrow|tmrw)\\b`, "i"), () => set(addDays(today, 1)))
      || take(new RegExp(`${on}\\btoday\\b`, "i"), () => set(today))
      || take(/\btonight\b/i, () => { out.time = "19:00"; return set(today); })
      || take(new RegExp(`\\b(?:(?:on|by|due|this) )?next (${ANY})\\b`, "i"), (m) => set(next(m[1], true)))
      || take(new RegExp(`\\b(?:on|by|due|this) (${ANY})\\b`, "i"), (m) => set(next(m[1])))
      || take(new RegExp(`\\b(${FULL})\\b`, "i"), (m) => set(next(m[1])))
      || take(new RegExp(`\\b(${ANY})\\b${EDGE}`, "i"), (m) => set(next(m[1]))));
  }

  const hm = (h: string, m: string | undefined, ap: string | undefined, guess = false): string | null => {
    let n = +h; const min = +(m ?? 0);
    if (min > 59 || n > 23 || (ap && (n < 1 || n > 12))) return null;
    if (ap) n = (n % 12) + (/p/i.test(ap) ? 12 : 0);
    else if (guess && n >= 1 && n < 8) n += 12;   // "at 3" is the afternoon
    return `${String(n).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  };
  const AP = "\\s?([ap])\\.?m\\b\\.?";
  const both = (a: string | null, b: string | null) => { if (!a || !b) return false; out.time = a; out.endTime = b; return true; };
  void (take(new RegExp(`\\b(?:at |from )?(\\d{1,2})(?::(\\d{2}))?(?:${AP})?\\s?(?:-|–|to|until)\\s?(\\d{1,2})(?::(\\d{2}))?${AP}`, "i"), (m) => {
      const b = hm(m[4], m[5], m[6]); let a = hm(m[1], m[2], m[3] ?? m[6]);
      if (!m[3] && a && b && a > b) a = hm(m[1], m[2], /p/i.test(m[6]) ? "a" : "p");   // 11-1pm starts in the morning
      return both(a, b);
    })
    || take(new RegExp(`\\b(?:at |by |@ ?)?(\\d{1,2})(?::(\\d{2}))?${AP}`, "i"), (m) => { const t = hm(m[1], m[2], m[3]); if (!t) return false; out.time = t; })
    || take(/\b(?:at |by |@ ?)?(\d{1,2}):(\d{2})\b/i, (m) => { const t = hm(m[1], m[2], undefined, !m[1].startsWith("0")); if (!t) return false; out.time = t; })
    || take(/\b(?:at )?(noon|midnight)\b/i, (m) => { out.time = m[1].toLowerCase() === "noon" ? "12:00" : "00:00"; })
    || take(/(?: at | ?@ ?)(\d{1,2})(?= (?:with|for|in|at|on|and) | *$)/i, (m) => { const t = hm(m[1], undefined, undefined, true); if (!t) return false; out.time = t; }));

  out.title = s.replace(/\s+/g, " ").trim().replace(/^[,;:\-–\s]+|[,;:\-–\s]+$/g, "").replace(/(?:\s+(?:on|at|from|by|due|every))+$/i, "").trim();
  if (out.kind === "reminder" && out.title) out.title = out.title[0].toUpperCase() + out.title.slice(1);
  if (!out.title) out.title = raw.trim();
  return out;
}
