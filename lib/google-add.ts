/** Opens Google Calendar's own form, filled in. Nothing is saved until the person does it there. */
export function googleAddLink(e: { title: string; date: string; time: string; minutes?: number; location?: string; details?: string }): string {
  const s = `${e.date}T${e.time}:00`, end = new Date(new Date(`${s}Z`).getTime() + (e.minutes ?? 120) * 60_000).toISOString().slice(0, 19);
  const f = (x: string) => x.replace(/[-:]/g, "");
  const q = new URLSearchParams({ action: "TEMPLATE", text: e.title, dates: `${f(s)}/${f(end)}` });
  if (e.location) q.set("location", e.location);
  if (e.details) q.set("details", e.details);
  return `https://calendar.google.com/calendar/render?${q}`;
}
