// 70/20/10, applied to goals: most growth comes from doing the work, some from
// people, a little from study. Each milestone carries its type, so a goal can
// say what it's missing and the home screen can name one next step.

export type StepKind = 70 | 20 | 10;
export const STEP_KINDS: { kind: StepKind; label: string; hint: string }[] = [
  { kind: 70, label: "On the job", hint: "Stretch work you do for real" },
  { kind: 20, label: "People", hint: "Mentors, feedback, relationships" },
  { kind: 10, label: "Learning", hint: "Courses, reading, certifications" },
];
export const kindLabel = (k: number | null | undefined) => STEP_KINDS.find((s) => s.kind === k)?.label ?? null;

export interface Step { id: string; goal_id: string; title: string; target_date: string | null; completed: boolean; completed_at?: string | null; kind?: number | null }
export interface StepGoal { id: string; title: string; status: string; target_date: string | null }

/** The soonest open step across active goals. Undated steps come last. */
export function nextStep(goals: StepGoal[], steps: Step[]): { step: Step; goal: StepGoal } | null {
  const active = new Map(goals.filter((g) => g.status === "active").map((g) => [g.id, g]));
  const open = steps.filter((s) => !s.completed && active.has(s.goal_id))
    .sort((a, b) => (a.target_date ?? "9999").localeCompare(b.target_date ?? "9999"));
  return open.length ? { step: open[0], goal: active.get(open[0].goal_id)! } : null;
}

/** The types a goal has no step for. Empty until it has at least one typed step. */
export function missingKinds(steps: Step[]): StepKind[] {
  if (!steps.some((s) => s.kind)) return [];
  return STEP_KINDS.map((k) => k.kind).filter((k) => !steps.some((s) => s.kind === k));
}

export function goalStatus(steps: Step[], today: string): { text: string; late: boolean } {
  if (!steps.length) return { text: "Needs a first step", late: false };
  const open = steps.filter((s) => !s.completed).sort((a, b) => (a.target_date ?? "9999").localeCompare(b.target_date ?? "9999"));
  if (!open.length) return { text: "Every step is done", late: false };
  if (open[0].target_date && open[0].target_date < today) return { text: `Late: ${open[0].title}`, late: true };
  return { text: `Next: ${open[0].title}`, late: false };
}

const EVERY: Record<string, number> = { weekly: 7, biweekly: 14, monthly: 30, quarterly: 91 };
/** Days until someone is due a conversation; negative is overdue, null is no rhythm. */
export function dueIn(frequency: string | null | undefined, last: string | null | undefined, today: string): number | null {
  const every = frequency ? EVERY[frequency] : undefined;
  if (!every) return null;
  if (!last) return 0;
  return every - Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${last.slice(0, 10)}T12:00:00Z`)) / 86_400_000);
}

/** Share of what was done in the window, by type. */
export function balance(counts: Record<StepKind, number>): { total: number; rows: { kind: StepKind; label: string; count: number; pct: number }[] } {
  const total = counts[70] + counts[20] + counts[10];
  return { total, rows: STEP_KINDS.map((k) => ({ kind: k.kind, label: k.label, count: counts[k.kind], pct: total ? Math.round((counts[k.kind] / total) * 100) : 0 })) };
}
