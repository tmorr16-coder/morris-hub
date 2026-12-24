// What a stored schedule means today. The stored words are left as they are.
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const scheduleWords = (s: string): string => {
  const w = s.match(/^Weekly · (\w{3})/);
  if (w) return `Every ${LONG[DAYS.indexOf(w[1])] ?? "week"}`;
  return ({ "Daily · AM": "Every morning", "Daily · PM": "Every evening", "Twice daily": "Morning and evening" } as Record<string, string>)[s] ?? s;
};

export interface Dose { slot: number; label: string }
/** Doses due on a date. Empty when it isn't a day for this one, or it's only as needed. */
export function dosesOn(schedule: string, date: string): Dose[] {
  const w = schedule.match(/^Weekly · (\w{3})/);
  if (w) return DAYS[new Date(`${date}T12:00:00Z`).getUTCDay()] === w[1] ? [{ slot: 0, label: "Today" }] : [];
  if (/as needed/i.test(schedule)) return [];
  if (/twice/i.test(schedule)) return [{ slot: 0, label: "Morning" }, { slot: 1, label: "Evening" }];
  return [{ slot: 0, label: /PM/.test(schedule) ? "Evening" : /AM/.test(schedule) ? "Morning" : "Today" }];
}
/** The next day a weekly one is due, after today. */
export function nextDay(schedule: string, today: string): string | null {
  if (!/^Weekly · /.test(schedule)) return null;
  for (let i = 1; i <= 7; i++) { const d = new Date(Date.parse(`${today}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10); if (dosesOn(schedule, d).length) return d; }
  return null;
}
