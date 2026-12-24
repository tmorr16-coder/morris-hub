// What Today opens with: the one thing about the day worth saying first.
// Pure, and worked out from what is actually on the calendar. Nothing here is
// generated, so it can't claim something that isn't on a list below it.

export interface DayItem { id: string; label: string; time: string; /** Minutes after local midnight; null when it has no time. */ mins: number | null }
export interface OpenItem { id: string; title: string; severity: "urgent" | "today" | "week" }

export type Brief =
  | { kind: "overlap"; text: string; ids: [string, string] }
  | { kind: "item"; text: string; id: string }
  | { kind: "next"; text: string; id: string }
  | { kind: "clear"; text: string };

/** Local minutes for an instant, in the person's own timezone. */
export function minsInTz(iso: string, tz: string): number {
  const [h, m] = new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz }).split(":").map(Number);
  return h * 60 + m;
}
/** "07:30" or "07:30:00", as stored for workouts and coursework: already local. */
export function minsOfClock(clock: string): number {
  const [h, m] = clock.split(":").map(Number);
  return h * 60 + (m || 0);
}
export function clockLabel(mins: number): string {
  const h = Math.floor(mins / 60) % 24, m = mins % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
/** Sorts as text, and keeps items with no time last. */
export const daySortKey = (date: string, mins: number | null): string =>
  mins === null ? `${date}T99:99` : `${date}T${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;

/** Timed items starting within half an hour of each other. */
export function overlaps(day: DayItem[]): [DayItem, DayItem][] {
  const t = day.filter((d) => d.mins !== null).sort((a, b) => a.mins! - b.mins!);
  const out: [DayItem, DayItem][] = [];
  for (let i = 1; i < t.length; i++) if (t[i].mins! - t[i - 1].mins! < 30) out.push([t[i - 1], t[i]]);
  return out;
}

const noDot = (s: string) => s.replace(/[.!?\s]+$/, "");

export function dayBrief(day: DayItem[], open: OpenItem[], nowMins: number): Brief {
  const ahead = day.filter((d) => d.mins !== null && d.mins >= nowMins);
  const clash = overlaps(ahead)[0];
  if (clash) {
    const [a, b] = clash;
    return { kind: "overlap", ids: [a.id, b.id], text: a.mins === b.mins ? `${noDot(a.label)} and ${noDot(b.label)} are both at ${a.time}.` : `${noDot(a.label)} at ${a.time} runs close to ${noDot(b.label)} at ${b.time}.` };
  }
  const urgent = open.find((o) => o.severity === "urgent");
  if (urgent) return { kind: "item", id: urgent.id, text: `${noDot(urgent.title)} is still waiting.` };
  const next = [...ahead].sort((a, b) => a.mins! - b.mins!)[0];
  if (next) return { kind: "next", id: next.id, text: `Next up: ${noDot(next.label)} at ${next.time}.` };
  const today = open.find((o) => o.severity === "today");
  if (today) return { kind: "item", id: today.id, text: `${noDot(today.title)} needs you today.` };
  return { kind: "clear", text: day.some((d) => d.mins !== null) ? "Nothing else is scheduled today." : "Nothing is scheduled today." };
}
