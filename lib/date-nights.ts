// Finding an evening that is actually free. Pure.

export interface EveningEvent { date: string; time: string | null; title: string }
const plus = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/** Fridays and Saturdays with nothing timed from 5 PM on, soonest first. Christmas is spoken for. */
export function openEvenings(events: EveningEvent[], today: string, weeks = 4): string[] {
  const busy = new Set(events.filter((e) => e.time !== null && e.time.slice(0, 5) >= "17:00").map((e) => e.date));
  return Array.from({ length: weeks * 7 }, (_, i) => plus(today, i))
    .filter((d) => [5, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay()) && !busy.has(d) && !["12-24", "12-25"].includes(d.slice(5)));
}

export const isDateNight = (title: string) => /^date night\b/i.test(title.trim());

/** Yelp's own search page. Only what the person typed goes in the address. */
export function yelpSearch(what: string, near: string): string {
  const q = new URLSearchParams({ find_desc: what || "Date night" });
  if (near.trim()) q.set("find_loc", near.trim());
  return `https://www.yelp.com/search?${q}`;
}

export const eveningLabel = (d: string, today: string) =>
  d === today ? "Tonight" : new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
