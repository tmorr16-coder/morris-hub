// What's left to do for a trip, worked out from its dates and bookings.
//
// A trip used to be a list of bookings with no opinion about them. These rules
// give it one: each task knows when it is due and, where the itinerary can
// answer, whether it is already done. A night with no room is the failure that
// matters most and the one nobody notices, so it is found night by night.

import type { Trip, TripSegment } from "./trips";

export interface TripTask {
  key: string;
  title: string;
  /** YYYY-MM-DD */
  due: string;
  done: boolean;
  /** Answered by the itinerary, so it can't be ticked by hand. */
  auto: boolean;
  /** The booking that would finish it. */
  add?: TripSegment["kind"];
}

const DAY = 86_400_000;
const at = (d: string) => Date.parse(`${d}T12:00:00Z`);
export const addDays = (d: string, n: number) => new Date(at(d) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((at(b) - at(a)) / DAY);

/** The calendar date a segment falls on where it happens, not in UTC. */
function localDate(iso: string | null | undefined, tz: string | null | undefined): string | null {
  if (!iso) return null;
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return null;
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz || "UTC" }).format(t); } catch { return t.toISOString().slice(0, 10); }
}

/** Nights between leaving and returning that no hotel covers. */
export function openNights(trip: Trip, segments: TripSegment[]): string[] {
  if (!trip.depart_date || !trip.return_date) return [];
  const stays = segments.filter((s) => s.kind === "hotel").map((s) => {
    const from = localDate(s.start_at, s.start_tz);
    // A hotel saved without a check-out can only vouch for its first night.
    const to = localDate(s.end_at, s.end_tz ?? s.start_tz) ?? (from ? addDays(from, 1) : null);
    return { from, to };
  });
  const out: string[] = [];
  for (let d = trip.depart_date; d < trip.return_date; d = addDays(d, 1)) {
    if (!stays.some((s) => s.from && s.to && s.from <= d && d < s.to)) out.push(d);
  }
  return out;
}

const nice = (d: string) => new Date(at(d)).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });

export function tripTasks(trip: Trip, segments: TripSegment[], ticked: Record<string, boolean> = {}): TripTask[] {
  const start = trip.depart_date;
  if (!start) return [];
  const end = trip.return_date ?? start;
  const nights = daysBetween(start, end);
  const flights = segments.filter((s) => s.kind === "flight").sort((a, b) => (a.start_at ?? "").localeCompare(b.start_at ?? ""));
  const has = (k: TripSegment["kind"]) => segments.some((s) => s.kind === k);
  const flying = flights.length > 0 || !has("rail");
  const out: TripTask[] = [];
  const add = (key: string, title: string, before: number, o: { done?: boolean; add?: TripSegment["kind"] } = {}) =>
    out.push({ key, title, due: addDays(start, -before), done: o.done ?? !!ticked[key], auto: o.done !== undefined, add: o.add });

  const days = Array.from({ length: nights + 1 }, (_, i) => new Date(at(addDays(start, i))).getUTCDay());
  if (days.some((d) => d !== 0 && d !== 6)) add("time_off", "Ask for the time off", 75);

  // "We're driving" is a real answer, so it settles the flight questions.
  if (flying && !ticked.not_flying) {
    const dates = flights.map((f) => localDate(f.start_at, f.start_tz));
    add("flight_out", "Book the flight there", 60, { done: dates.some((d) => !!d && d <= addDays(start, 1)), add: "flight" });
    if (nights > 0) add("flight_home", "Book the flight home", 60, { done: dates.some((d, i) => !!d && d >= addDays(end, -1) && (d > addDays(start, 1) || i > 0)), add: "flight" });
  }
  if (nights > 0 && !ticked.no_hotel) {
    const open = openNights(trip, segments);
    const title = !open.length || open.length === nights ? "Book a place to stay"
      : open.length === 1 ? `Find a room for ${nice(open[0])}` : `Find a room for ${open.length} open nights`;
    add("stay", title, 45, { done: open.length === 0, add: "hotel" });
  }
  if (flying && !ticked.not_flying) add("car", "Decide on a car or rides", 30, has("car") ? { done: true } : {});
  if (nights > 1) add("tickets", "Book tickets and dinners", 30);
  if (!flying || ticked.not_flying) add("tires", "Check tires and oil", 7);
  add("pack", "Pack", 1);
  if (nights > 1) add("house", "Hold the mail and lock up", 1);
  for (const f of flights) {
    const d = localDate(f.start_at, f.start_tz);
    if (d) out.push({ key: `checkin_${f.id ?? d}`, title: `Check in for ${[f.carrier, f.number].filter(Boolean).join(" ") || f.title || "your flight"}`, due: addDays(d, -1), done: !!ticked[`checkin_${f.id ?? d}`], auto: false });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

export const nextTask = (tasks: TripTask[]) => tasks.find((t) => !t.done) ?? null;

export function dueLabel(due: string, today: string): string {
  const n = daysBetween(today, due);
  if (n < 0) return "Do this now";
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n < 14) return `In ${n} days`;
  return `By ${new Date(at(due)).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(due.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}), timeZone: "UTC" })}`;
}
