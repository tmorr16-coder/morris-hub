const plusDay = (d: string) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };

/** Opens Google Calendar's own form, filled in. Nothing is saved until the person does it there. No time means all day, through `endDate`. */
export function googleAddLink(e: { title: string; date: string; time: string | null; endDate?: string | null; minutes?: number; location?: string; details?: string; tz?: string; rrule?: string | null }): string {
  const f = (x: string) => x.replace(/[-:]/g, "");
  let dates: string;
  if (e.time) {
    const s = `${e.date}T${e.time}:00`, end = new Date(new Date(`${s}Z`).getTime() + (e.minutes ?? 120) * 60_000).toISOString().slice(0, 19);
    dates = `${f(s)}/${f(end)}`;
  } else dates = `${f(e.date)}/${f(plusDay(e.endDate ?? e.date))}`;
  const q = new URLSearchParams({ action: "TEMPLATE", text: e.title, dates });
  if (e.location) q.set("location", e.location);
  if (e.details) q.set("details", e.details);
  if (e.tz && e.time) q.set("ctz", e.tz);
  if (e.rrule) q.set("recur", `RRULE:${e.rrule}`);
  return `https://calendar.google.com/calendar/render?${q}`;
}
