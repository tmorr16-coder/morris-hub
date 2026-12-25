"use server";

// Saves for a child's own path. The child's screen may read a set and hand one
// in; only a parent may move him along the path by hand.

/* eslint-disable @typescript-eslint/no-explicit-any */

import { randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { getCurrentUserId } from "@/lib/supabase/auth-utils";
import { childForGuardian } from "./children";
import { childScreenAccess } from "./kid-device";
import { starsFor } from "./workbook";
import { familyDay, fromRow, toRow } from "./path/data";
import { applySet, checkItem, checkNext, exampleFor, isSubject, PATHS, placeAt, planSet, skillIndex, type CheckAnswer, type SkillState } from "./path/mastery";
import type { PathExample, PathItem, PathSubject } from "./path/types";

const db = () => createServiceClient() as any;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function refresh(childId: string) { for (const p of [`/children/${childId}`, `/children/${childId}/kid`, "/kid"]) revalidatePath(p); }

async function read(childId: string, subject: PathSubject): Promise<SkillState[] | null> {
  const { data, error } = await db().schema("hub").from("child_path_skills").select("*").eq("child_id", childId).eq("subject", subject);
  if (error) { console.error("[children/path]", error.message); return null; }
  return ((data ?? []) as any[]).map(fromRow);
}
async function write(childId: string, subject: PathSubject, states: SkillState[]): Promise<string | null> {
  if (!states.length) return null;
  const { error } = await db().schema("hub").from("child_path_skills").upsert(states.map((s) => toRow(childId, subject, s)), { onConflict: "child_id,subject,skill" });
  return error?.message ?? null;
}

export interface OpenedSet { error?: string; check?: PathItem; skill?: { id: string; title: string; goal: string } | null; items?: PathItem[]; example?: PathExample | null; examples?: Record<string, PathExample> }

/** Today's set, or the first question of the starting check when there is no starting place yet. */
export async function openPath(childId: string, subject: PathSubject): Promise<OpenedSet> {
  if (!isSubject(subject) || !(await childScreenAccess(childId))) return { error: "Not found" };
  const states = await read(childId, subject);
  if (!states) return { error: "Unavailable" };
  if (!states.length) {
    // A check that ended at the very first skill leaves nothing solid behind, so look for the check itself.
    const { data } = await db().schema("hub").from("child_path_sets").select("id").eq("child_id", childId).eq("subject", subject).eq("kind", "check").limit(1);
    if (!data?.length) return { check: checkItem(subject, 0, randomInt(1e9)) };
  }
  const seed = randomInt(1e9), set = planSet(subject, states, familyDay(), seed);
  // One worked example for each skill in the set, so "Show me how" never waits.
  const examples: Record<string, PathExample> = {};
  for (const id of new Set(set.items.map((i) => i.skill))) examples[id] = exampleFor(PATHS[subject][skillIndex(subject, id)], seed + skillIndex(subject, id) + 1, set.items);
  return { skill: set.skill && { id: set.skill.id, title: set.skill.title, goal: set.skill.goal }, items: set.items, example: set.skill && set.showExample ? examples[set.skill.id] : null, examples };
}

const cleanAnswers = (subject: PathSubject, v: unknown): CheckAnswer[] => (Array.isArray(v) ? v : []).slice(0, 40).map((a) => ({ index: Math.trunc(Number(a?.index)), right: a?.right === true })).filter((a) => a.index >= 0 && a.index < PATHS[subject].length);

/** The next question of the starting check, or the starting place, saved. */
export async function stepCheck(childId: string, subject: PathSubject, answers: CheckAnswer[], setId: string): Promise<{ error?: string; item?: PathItem; done?: true; startsAt?: string }> {
  if (!isSubject(subject) || !UUID.test(setId) || !(await childScreenAccess(childId))) return { error: "Not found" };
  const list = cleanAnswers(subject, answers), step = checkNext(subject, list);
  if ("ask" in step) return { item: checkItem(subject, step.ask, randomInt(1e9)) };
  const states = await read(childId, subject);
  if (!states) return { error: "Unavailable" };
  const today = familyDay(), title = PATHS[subject][step.start]?.title ?? "Review";
  // Someone may already have set a place while this check was open. Keep that.
  if (!states.length) {
    const failed = await write(childId, subject, placeAt(subject, [], step.start, today, "check"));
    if (failed) return { error: failed };
  }
  const { error } = await db().schema("hub").from("child_path_sets").upsert({ id: setId, child_id: childId, subject, kind: "check", skill: PATHS[subject][step.start]?.id ?? null, done_on: today, first_try: list.filter((a) => a.right).length, total: list.length, results: list }, { onConflict: "id", ignoreDuplicates: true });
  if (error) return { error: error.message };
  refresh(childId);
  return { done: true, startsAt: title };
}

export interface SavedSet { error?: string; stars?: number; mastered?: string | null; nextGoal?: string | null }

/** Hand in a finished set. Sent twice, it counts once. */
export async function savePath(childId: string, input: { setId: string; subject: PathSubject; seconds: number; results: { skill: string; label: string; firstTry: boolean }[] }): Promise<SavedSet> {
  const { subject, setId } = input;
  const access = isSubject(subject) && UUID.test(setId) ? await childScreenAccess(childId) : null;
  if (!access) return { error: "Not found" };
  const results = (Array.isArray(input.results) ? input.results : []).slice(0, 20).map((r) => ({ skill: String(r.skill), label: String(r.label).slice(0, 60), firstTry: r.firstTry === true })).filter((r) => skillIndex(subject, r.skill) >= 0);
  if (!results.length) return { error: "Nothing to save" };
  const states = await read(childId, subject);
  if (!states) return { error: "Unavailable" };
  const svc = db(), today = familyDay(), out = applySet(subject, states, results, today), right = results.filter((r) => r.firstTry).length, stars = starsFor(right, results.length);
  const on = PATHS[subject].find((k) => states.find((s) => s.skill === k.id)?.status !== "solid");

  const { error: dup } = await svc.schema("hub").from("child_path_sets").insert({ id: setId, child_id: childId, subject, kind: "daily", skill: on?.id ?? null, done_on: today, first_try: right, total: results.length, seconds: Math.max(0, Math.min(7200, Math.round(Number(input.seconds) || 0))), results });
  if (dup?.code === "23505") return { stars, mastered: null, nextGoal: null };
  if (dup) return { error: dup.message };
  const failed = await write(childId, subject, out.changed);
  // Take the set back if the place on the path could not be kept, so trying again works.
  if (failed) { await svc.schema("hub").from("child_path_sets").delete().eq("id", setId).eq("child_id", childId); return { error: failed }; }

  const missed = [...new Set(results.filter((r) => !r.firstTry).map((r) => r.label))].slice(0, 5);
  // Kept as a finished job too: stars, the streak and the parents' list all read from there.
  const { error: taskErr } = await svc.schema("hub").from("child_tasks").insert({
    child_id: childId, kind: "custom", title: `Daily practice: ${subject === "math" ? "Math" : "Reading"}`, instructions: null, payload: { path: { subject, setId } },
    assigned_by: access.actorUserId, completed_at: new Date().toISOString(), stars,
    child_note: `${right} of ${results.length} right first try${on ? `. ${on.title}` : ""}${out.mastered ? ", now solid" : ""}${missed.length ? `. Missed: ${missed.join("; ")}` : ""}`.slice(0, 400),
  });
  if (taskErr) console.error("[children/path] stars not saved:", taskErr.message);
  refresh(childId);
  return { stars: taskErr ? 0 : stars, mastered: out.mastered?.goal ?? null, nextGoal: out.mastered ? out.next?.goal ?? null : null };
}

/** A parent sets the place by hand, or clears it so the starting check runs again. */
export async function setPathPlace(childId: string, subject: PathSubject, skill: string | null): Promise<{ error?: string }> {
  const userId = await getCurrentUserId();
  if (!userId || !UUID.test(childId) || !isSubject(subject)) return { error: "Not found" };
  const svc = db();
  if (!(await childForGuardian(svc, childId, userId))) return { error: "Not found" };
  if (skill === null) {
    // Only his place is cleared. The record of every set stays, apart from the old check that would skip the new one.
    const a = await svc.schema("hub").from("child_path_skills").delete().eq("child_id", childId).eq("subject", subject);
    const b = a.error ? a : await svc.schema("hub").from("child_path_sets").delete().eq("child_id", childId).eq("subject", subject).eq("kind", "check");
    if (b.error) return { error: b.error.message };
  } else {
    const at = skillIndex(subject, skill), states = at < 0 ? null : await read(childId, subject);
    if (!states) return { error: "Not found" };
    const next = placeAt(subject, states, at, familyDay(), "parent");
    // Starting at the very first skill has nothing before it to save; a row for it says the place was chosen.
    if (!next.some((s) => s.skill === skill)) next.push({ skill, status: "learning", strongDays: 0, strongOn: null, slips: 0, box: 0, dueOn: null, lastOn: null, solidOn: null, via: "parent" });
    const failed = await write(childId, subject, next);
    if (failed) return { error: failed };
  }
  refresh(childId);
  return {};
}
