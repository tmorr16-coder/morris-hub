import { DEFAULT_TIMEZONE } from "@/lib/timezone";
import { SUBJECTS, summarise, type PathSummary, type SkillState } from "./mastery";
import type { PathSubject } from "./types";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** The family's day, not the server's: an evening set must not count as tomorrow's. */
export function familyDay(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: DEFAULT_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export const fromRow = (r: any): SkillState => ({ skill: r.skill, status: r.status, strongDays: r.strong_days ?? 0, strongOn: r.strong_on, slips: r.slips ?? 0, box: r.box ?? 0, dueOn: r.due_on, lastOn: r.last_on, solidOn: r.solid_on, via: r.via ?? "practice" });
export const toRow = (childId: string, subject: PathSubject, s: SkillState) => ({ child_id: childId, subject, skill: s.skill, status: s.status, strong_days: s.strongDays, strong_on: s.strongOn, slips: s.slips, box: s.box, due_on: s.dueOn, last_on: s.lastOn, solid_on: s.solidOn, via: s.via, updated_at: new Date().toISOString() });

/** The caller has already checked who is asking. Null when the tables are missing, so the page simply leaves it out. */
export async function loadPath(db: any, childId: string, now = new Date()): Promise<PathSummary[] | null> {
  const [skills, sets] = await Promise.all([
    db.schema("hub").from("child_path_skills").select("*").eq("child_id", childId),
    db.schema("hub").from("child_path_sets").select("subject, kind, skill, done_on, first_try, total, seconds").eq("child_id", childId).order("created_at", { ascending: false }).limit(60),
  ]);
  if (skills.error || sets.error) { console.error("[children/path]", (skills.error ?? sets.error).message); return null; }
  const today = familyDay(now);
  return SUBJECTS.map(({ id }) => summarise(id,
    ((skills.data ?? []) as any[]).filter((r) => r.subject === id).map(fromRow),
    ((sets.data ?? []) as any[]).filter((r) => r.subject === id).map((r) => ({ on: r.done_on, skill: r.skill, right: r.first_try, total: r.total, seconds: r.seconds, kind: r.kind })), today));
}
