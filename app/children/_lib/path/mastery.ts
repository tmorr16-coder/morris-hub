// How a child moves along his own path.
//
// Separate from the school's week on purpose: the newsletter decides what is
// practised for class, and this decides what comes next for the child. Four
// ideas, none of them new:
//
//   One new thing at a time. The first skill not yet solid is the one he is on.
//   Solid means twice. Strong work on two different days, not one good night —
//     unless the very first go is perfect, which says he already had it.
//   Nothing is finished for good. A solid skill comes back after 2 days, then
//     5, 12, 30, 60 and 120. Miss it twice running and it is learned again.
//   Stuck is useful. A hard set brings the example back and mixes in the skill
//     underneath, and two in a row tells the parents.
//
// Pure, so the rules can be tested without a database.

import { int, rng } from "../workbook";
import { MATH_PATH } from "./math";
import { READING_PATH } from "./reading";
import type { PathExample, PathItem, PathSkill, PathSubject } from "./types";

export const PATHS: Record<PathSubject, PathSkill[]> = { math: MATH_PATH, reading: READING_PATH };
export const SUBJECTS: { id: PathSubject; label: string }[] = [{ id: "math", label: "Math" }, { id: "reading", label: "Reading" }];
export const isSubject = (v: unknown): v is PathSubject => v === "math" || v === "reading";
export const skillIndex = (subject: PathSubject, id: string) => PATHS[subject].findIndex((s) => s.id === id);

/** Days until a solid skill is looked at again, longer each time it holds. */
export const REVIEW_DAYS = [2, 5, 12, 30, 60, 120];
export const NEW_PER_SET = 7;
export const REVIEW_PER_SET = 3;
export const STRONG = 0.85;            // 6 of 7
export const HARD = 0.6;
export const DAYS_TO_MASTER = 2;

export interface SkillState {
  skill: string;
  status: "learning" | "solid";
  /** Different days of strong work so far. */
  strongDays: number;
  strongOn: string | null;
  /** Hard sets in a row (learning), or misses in a row (solid). */
  slips: number;
  /** Which review comes next, into REVIEW_DAYS. */
  box: number;
  dueOn: string | null;
  lastOn: string | null;
  solidOn: string | null;
  /** How it became solid: worked for, or skipped by the starting check or a parent. */
  via: "practice" | "check" | "parent";
}
export interface SetResult { skill: string; firstTry: boolean }

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
const byId = (states: SkillState[]) => new Map(states.map((s) => [s.skill, s]));

/** The skill he is on: the first that is not solid. Null when the whole path is. */
export function currentSkill(subject: PathSubject, states: SkillState[]): PathSkill | null {
  const m = byId(states);
  return PATHS[subject].find((k) => m.get(k.id)?.status !== "solid") ?? null;
}

function problems(k: PathSkill, count: number, r: () => number, prefix: string, seen: Set<string>): PathItem[] {
  const out: PathItem[] = [];
  for (let guard = 0; out.length < count && guard < 300; guard++) {
    const p = k.make(r), key = `${p.passage ?? ""}|${p.display}|${p.say}`;
    // A small skill (adding 1) runs out of different problems; allow repeats then.
    if (seen.has(key) && guard < 150) continue;
    seen.add(key);
    out.push({ id: `${prefix}${out.length}`, skill: k.id, ...p });
  }
  return out;
}

export interface PathSet { skill: PathSkill | null; items: PathItem[]; showExample: boolean }

/** Today's set: mostly the skill he is on, with up to three from what is due for another look. */
export function planSet(subject: PathSubject, states: SkillState[], today: string, seed: number): PathSet {
  const r = rng(seed), path = PATHS[subject], m = byId(states), skill = currentSkill(subject, states), seen = new Set<string>();
  const solid = path.filter((k) => m.get(k.id)?.status === "solid");
  const due = solid.filter((k) => (m.get(k.id)!.dueOn ?? today) <= today).sort((a, b) => (m.get(a.id)!.dueOn ?? "").localeCompare(m.get(b.id)!.dueOn ?? ""));
  const room = skill ? REVIEW_PER_SET : NEW_PER_SET + REVIEW_PER_SET;
  const review: PathItem[] = [];
  if (due.length) for (let i = 0; i < room; i++) review.push(...problems(due[i % due.length], 1, r, `r${i}-`, seen));
  const st = skill ? m.get(skill.id) : undefined;
  // After a hard set, the skill underneath comes along, unless reviews fill the room.
  if (skill && st && st.slips > 0 && review.length < room) {
    const under = path[path.indexOf(skill) - 1];
    if (under) review.push(...problems(under, room - review.length, r, "u", seen));
  }
  // Everything solid and nothing due: keep the hardest ones warm.
  if (!skill && !review.length) for (let i = 0; i < room; i++) review.push(...problems(solid[Math.max(0, solid.length - 1 - int(r, 0, 5))], 1, r, `w${i}-`, seen));
  const fresh = skill ? problems(skill, NEW_PER_SET, r, "n", seen) : [];
  // Settle in with the new skill, then alternate: mixing is what makes it stick.
  const items = fresh.splice(0, 3);
  while (fresh.length || review.length) { if (review.length) items.push(review.shift()!); items.push(...fresh.splice(0, 2)); }
  return { skill, items, showExample: !!skill && (!st || st.lastOn === null || st.slips > 0) };
}

const blank = (skill: string): SkillState => ({ skill, status: "learning", strongDays: 0, strongOn: null, slips: 0, box: 0, dueOn: null, lastOn: null, solidOn: null, via: "practice" });

export interface SetOutcome { changed: SkillState[]; mastered: PathSkill | null; next: PathSkill | null; rate: number | null }

/** What a finished set changes. */
export function applySet(subject: PathSubject, states: SkillState[], results: SetResult[], today: string): SetOutcome {
  const m = byId(states), skill = currentSkill(subject, states), changed: SkillState[] = [];
  const groups = new Map<string, { right: number; total: number }>();
  for (const r of results) { const g = groups.get(r.skill) ?? { right: 0, total: 0 }; g.total++; if (r.firstTry) g.right++; groups.set(r.skill, g); }
  let mastered: PathSkill | null = null, rate: number | null = null;
  for (const [id, g] of groups) {
    const k = PATHS[subject].find((s) => s.id === id);
    if (!k) continue;
    const before = m.get(id);
    if (skill && id === skill.id) {
      if (g.total < 5) continue;                       // too little to judge
      rate = g.right / g.total;
      const s = { ...(before ?? blank(id)), lastOn: today };
      if (rate >= STRONG) {
        const knewIt = !before && rate === 1;
        if (s.strongOn !== today) { s.strongDays += 1; s.strongOn = today; }
        s.slips = 0;
        if (knewIt || s.strongDays >= DAYS_TO_MASTER) { Object.assign(s, { status: "solid", solidOn: today, box: 0, dueOn: addDays(today, REVIEW_DAYS[0]), via: "practice" }); mastered = k; }
      } else if (rate < HARD) { s.strongDays = 0; s.strongOn = null; s.slips += 1; }
      else s.slips = 0;
      changed.push(s);
    } else if (before?.status === "solid" && (before.dueOn ?? today) <= today) {
      const s = { ...before, lastOn: today };
      if (g.right === g.total) { s.slips = 0; s.box = Math.min(REVIEW_DAYS.length - 1, s.box + 1); s.dueOn = addDays(today, REVIEW_DAYS[s.box]); }
      else if (s.slips >= 1) Object.assign(s, { status: "learning", strongDays: DAYS_TO_MASTER - 1, strongOn: null, slips: 0, box: 0, dueOn: null, solidOn: null, via: "practice" });
      else { s.slips = 1; s.box = 0; s.dueOn = addDays(today, 1); }
      changed.push(s);
    }
  }
  const after = [...states.filter((s) => !changed.some((c) => c.skill === s.skill)), ...changed];
  return { changed, mastered, next: currentSkill(subject, after), rate };
}

/** Put him at a skill: everything before it counts as known, and is looked at again over the next two weeks. */
export function placeAt(subject: PathSubject, states: SkillState[], index: number, today: string, via: "check" | "parent"): SkillState[] {
  const path = PATHS[subject], at = Math.max(0, Math.min(path.length, index)), m = byId(states);
  return path.flatMap((k, i): SkillState[] => {
    const before = m.get(k.id);
    if (i < at) return before?.status === "solid" ? [before] : [{ ...blank(k.id), status: "solid", solidOn: today, via, dueOn: addDays(today, 2 + ((at - 1 - i) % 7) * 2) }];
    // Moving back means learning it again from here on, so later ones are cleared too.
    return before && before.status === "solid" ? [{ ...blank(k.id) }] : before ? [before] : [];
  });
}

// ── Finding the starting place ──────────────────────────────────────────────
// A few problems, beginning at the very first skill and jumping ahead while he
// is right. A miss gets a second problem of the same kind, so one slip does
// not decide it. It ends where he misses both, or after eighteen.

export interface CheckAnswer { index: number; right: boolean }
export const CHECK_LIMIT = 18;

/** The next skill to ask about, or where he should start. */
export function checkNext(subject: PathSubject, answers: CheckAnswer[]): { ask: number } | { start: number } {
  const size = PATHS[subject].length;
  if (!answers.length) return { ask: 0 };
  const passed = new Set(answers.filter((a) => a.right).map((a) => a.index));
  const misses = (i: number) => answers.filter((a) => a.index === i && !a.right).length;
  const failed = [...new Set(answers.map((a) => a.index))].filter((i) => misses(i) >= 2 && !passed.has(i)).sort((a, b) => a - b)[0];
  const top = Math.max(-1, ...[...passed].filter((i) => failed === undefined || i < failed));
  if (failed !== undefined) {
    // The one skipped on the way up may be the real gap. Ask it before deciding.
    const between = top + 1;
    if (between < failed && answers.length < CHECK_LIMIT) return { ask: between };
    return { start: between < failed ? between : failed };
  }
  if (answers.length >= CHECK_LIMIT) return { start: Math.min(size, top + 1) };
  const last = answers[answers.length - 1];
  if (!last.right) return { ask: last.index };
  if (top >= size - 1) return { start: size };
  return { ask: Math.min(size - 1, top + (answers.length < 2 ? 1 : 2)) };
}

export function checkItem(subject: PathSubject, index: number, seed: number): PathItem {
  const k = PATHS[subject][index];
  return problems(k, 1, rng(seed), `k${index}-`, new Set())[0];
}

/** A worked example with its own numbers, never one of the problems on his page. */
export function exampleFor(k: PathSkill, seed: number, avoid: PathItem[]): PathExample {
  const shown = avoid.map((a) => a.display);
  if (k.example) return k.example(seed, shown);
  const r = rng(seed), asked = new Set(avoid.map((a) => `${a.passage ?? ""}|${a.display}|${a.say}`));
  let p = k.make(r);
  for (let i = 0; i < 40 && asked.has(`${p.passage ?? ""}|${p.display}|${p.say}`); i++) p = k.make(r);
  return { choices: p.choices, clock: p.clock, bar: p.bar, problem: [p.passage, p.display].filter(Boolean).join("\n"), steps: p.steps, result: p.kind === "choice" ? p.answer : p.display.includes("\u25A1") ? p.display.replace("\u25A1", p.answer) : /=$/.test(p.display) ? `${p.display} ${p.answer}` : p.answer };
}

// ── For the parents ─────────────────────────────────────────────────────────

export interface PathSummary {
  subject: PathSubject;
  label: string;
  /** False until the starting check or a parent has set the first skill. */
  started: boolean;
  solid: number;
  total: number;
  /** Grade the current skill is usually taught in. Null when the path is finished. */
  grade: number | null;
  current: { id: string; title: string; goal: string; strongDays: number; hardSets: number } | null;
  nextUp: string[];
  dueReviews: number;
  doneToday: boolean;
  skills: { id: string; title: string; grade: number; state: "solid" | "current" | "ahead"; via?: SkillState["via"]; solidOn?: string | null }[];
  recent: { on: string; title: string; right: number; total: number; seconds: number | null }[];
}

export function summarise(subject: PathSubject, states: SkillState[], sets: { on: string; skill: string | null; right: number; total: number; seconds: number | null; kind: string }[], today: string): PathSummary {
  const path = PATHS[subject], m = byId(states), now = currentSkill(subject, states), at = now ? path.indexOf(now) : path.length, st = now ? m.get(now.id) : undefined;
  return {
    subject, label: SUBJECTS.find((s) => s.id === subject)!.label,
    started: states.length > 0 || sets.some((s) => s.kind === "check"),
    solid: path.filter((k) => m.get(k.id)?.status === "solid").length, total: path.length,
    grade: now?.grade ?? null,
    current: now ? { id: now.id, title: now.title, goal: now.goal, strongDays: st?.strongDays ?? 0, hardSets: st?.slips ?? 0 } : null,
    nextUp: path.slice(at + 1).filter((k) => m.get(k.id)?.status !== "solid").slice(0, 2).map((k) => k.title),
    dueReviews: states.filter((s) => s.status === "solid" && s.dueOn && s.dueOn <= today).length,
    doneToday: sets.some((s) => s.kind === "daily" && s.on === today),
    skills: path.map((k) => { const s = m.get(k.id); return { id: k.id, title: k.title, grade: k.grade, state: s?.status === "solid" ? "solid" : k === now ? "current" : "ahead", via: s?.via, solidOn: s?.solidOn }; }),
    recent: sets.filter((s) => s.kind === "daily").slice(0, 7).map((s) => ({ on: s.on, title: path.find((k) => k.id === s.skill)?.title ?? "Review", right: s.right, total: s.total, seconds: s.seconds })),
  };
}

/** "Working at 2nd grade level, 1 year ahead of his class", from the two grades. */
export function aheadText(working: number | null, schoolGrade: string | null): string {
  if (working === null) return "Finished every skill here";
  const ord = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;
  const school = schoolGrade === "Kindergarten" ? 0 : Number(/^(\d+)/.exec(schoolGrade ?? "")?.[1] ?? NaN);
  const base = `Working on ${ord(working)} grade skills`;
  if (Number.isNaN(school) || working <= school) return base;
  const n = working - school;
  return `${base}, ${n} grade${n === 1 ? "" : "s"} ahead of school`;
}
