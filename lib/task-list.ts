import { minsInTz, clockLabel } from "./day-brief";

export type TaskKind = "reminder" | "course_reminder" | "todo";
export interface TaskItem { id: string; kind: TaskKind; title: string; /** instant, for something with a time */ at: string | null; /** YYYY-MM-DD, or null for no date */ date: string | null; repeats: string | null; high: boolean; note: string | null; steps: string[] }
export type Bucket = "Late" | "Today" | "Tomorrow" | "Next 7 days" | "Later" | "No date";
export const BUCKETS: Bucket[] = ["Late", "Today", "Tomorrow", "Next 7 days", "Later", "No date"];

const plus = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const dateIn = (iso: string, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));

export function bucketOf(t: Pick<TaskItem, "date">, today: string): Bucket {
  if (!t.date) return "No date";
  if (t.date < today) return "Late";
  if (t.date === today) return "Today";
  if (t.date === plus(today, 1)) return "Tomorrow";
  return t.date <= plus(today, 7) ? "Next 7 days" : "Later";
}

export function whenText(t: TaskItem, today: string, tz: string): string {
  if (!t.date) return "";
  const time = t.at ? clockLabel(minsInTz(t.at, tz)) : "";
  const b = bucketOf(t, today);
  const day = new Date(`${t.date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
  return [b === "Today" || b === "Tomorrow" ? time : [day, time].filter(Boolean).join(", "), t.repeats].filter(Boolean).join(", ");
}
export const sortTasks = (l: TaskItem[]) => [...l].sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999") || Number(b.high) - Number(a.high) || (a.at ?? "").localeCompare(b.at ?? ""));
