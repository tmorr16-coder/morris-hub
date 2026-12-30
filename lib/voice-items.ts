// What someone said, as things to file.
//
// The sorting is done by a model (app/api/voice/sort). Everything here is the
// part that must not be left to one: which kinds exist, what each needs before
// it can be saved, and how a spoken workout becomes a plan the tracker opens.
// Pure and client-safe, so the check screen and the server agree.

import { addDays, isClock, isDay, REPEATS } from "./calendar-items";
import type { Recurrence } from "./reminders";
import { parsePassage, passageLabel } from "./scripture";

export const KINDS = ["todo", "reminder", "work", "event", "date", "workout", "bible", "journal", "shopping", "meal", "step"] as const;
export type VoiceKind = (typeof KINDS)[number];

/** What each kind is called on the check screen, and the app it lands in. */
export const KIND_INFO: Record<VoiceKind, { label: string; place: string }> = {
  todo: { label: "To-do", place: "Tasks" },
  reminder: { label: "Reminder", place: "Tasks" },
  work: { label: "Work reminder", place: "Career and Tasks" },
  event: { label: "Event", place: "Family calendar" },
  date: { label: "Birthday or date", place: "Family calendar" },
  workout: { label: "Workout", place: "Workout schedule" },
  bible: { label: "Bible reflection", place: "Bible notes" },
  journal: { label: "Journal entry", place: "Journal" },
  shopping: { label: "Shopping item", place: "Shopping list" },
  meal: { label: "Meal", place: "Nutrition" },
  step: { label: "Career step", place: "Career goal" },
};

export const REMINDER_CATEGORIES = ["bill", "medication", "workout", "appointment", "personal", "general"] as const;
export type ReminderCategory = (typeof REMINDER_CATEGORIES)[number];
export const MEALS = ["breakfast", "lunch", "dinner", "snack"] as const;
export type Meal = (typeof MEALS)[number];

export interface VoiceItem {
  kind: VoiceKind;
  title: string;
  /** The words of a reflection or journal entry, or details for a reminder, or one exercise a line for a workout. */
  text: string;
  /** YYYY-MM-DD on the person's own calendar, or "". */
  date: string;
  /** HH:MM, 24-hour, on the person's own clock, or "". */
  time: string;
  /** When an event ends, or "". */
  endTime: string;
  repeat: Recurrence;
  category: ReminderCategory;
  high: boolean;
  meal: Meal;
  /** A Bible reference as typed, "Romans 8:28". */
  passage: string;
  /** The career goal a step belongs to. */
  goalId: string;
}

export const MAX_ITEMS = 20;
export const MAX_WORDS = 6000;

export const hasBody = (k: VoiceKind) => k === "bible" || k === "journal";
export const hasDate = (k: VoiceKind) => !hasBody(k) && k !== "shopping";
export const hasTime = (k: VoiceKind) => k === "reminder" || k === "work" || k === "event" || k === "workout";
export const canRepeat = (k: VoiceKind) => k === "reminder" || k === "work" || k === "event" || k === "date";
const needsDate = (k: VoiceKind) => hasTime(k) || k === "date" || k === "meal";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const oneOf = <T extends string>(list: readonly T[], v: unknown, fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

/** One item with every field present and legal, or null when there is nothing in it. */
export function cleanItem(raw: unknown): VoiceItem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const kind = oneOf(KINDS, r.kind, "todo");
  const text = str(r.text, 8000);
  const title = str(r.title, 300) || (hasBody(kind) ? "" : text.split("\n")[0].slice(0, 300));
  if (!title && !text) return null;
  
  return {
    kind, title, text,
    date: isDay(r.date) ? r.date : "",
    time: isClock(r.time) ? r.time : "",
    endTime: isClock(r.endTime) ? r.endTime : "",
    repeat: oneOf(REPEATS.map(([v]) => v), r.repeat, "once"),
    category: oneOf(REMINDER_CATEGORIES, r.category, "general"),
    high: r.high === true,
    meal: oneOf(MEALS, r.meal, "snack"),
    passage: str(r.passage, 80),
    goalId: str(r.goalId, 60),
  };
}

/**
 * Fill what was left unsaid, so the check screen opens on something that can be
 * saved. `today` and `now` are the person's own date and HH:MM.
 */
export function withDefaults(item: VoiceItem, today: string, now: string): VoiceItem {
  const i = { ...item };
  // "Remind me to call Sam" names no day, and a made-up one would be wrong.
  if (["reminder", "event", "date"].includes(i.kind) && !i.date && !i.time) return { ...i, kind: "todo", repeat: "once" };
  if (!i.date && needsDate(i.kind)) i.date = i.time && i.time <= now && i.kind !== "meal" ? addDays(today, 1) : today;
  // An event with no time is an all-day one.
  if (!i.time && hasTime(i.kind) && i.kind !== "event") {
    const hour = Number(now.slice(0, 2)) + 1;
    i.time = i.date === today && now >= "09:00" ? (hour < 24 ? `${String(hour).padStart(2, "0")}:00` : "23:59") : "09:00";
  }
  return i;
}

/** Why an item can't be saved yet, in words for the person, or "". */
export function problem(i: VoiceItem): string {
  if (hasBody(i.kind)) {
    if (!i.text) return "Add some words first.";
    if (i.kind === "bible" && i.passage && !parsePassage(i.passage)) return "We can’t find that passage. Try “Romans 8:28”.";
    return "";
  }
  if (!i.title) return "Add a title first.";
  if (needsDate(i.kind) && !i.date) return "Pick a day.";
  if (i.kind === "step" && !i.goalId) return "Pick a goal.";
  return "";
}

/** Where a saved item can be seen. A reflection with no passage has no page in the Bible, so it is a journal entry. */
export function placeOf(i: VoiceItem): { name: string; href: string } {
  switch (i.kind) {
    case "work": return { name: "Career", href: "/career" };
    case "event": case "date": return { name: "Family calendar", href: "/home/family/calendar" };
    case "workout": return { name: "Workout schedule", href: "/health/train" };
    case "bible": return i.passage ? { name: "Bible notes", href: "/bible/notes" } : { name: "Journal", href: "/home/journal" };
    case "journal": return { name: "Journal", href: "/home/journal" };
    case "shopping": return { name: "Shopping list", href: "/home/family/shopping" };
    case "meal": return { name: "Nutrition", href: "/health/nutrition" };
    case "step": return { name: "Career goal", href: `/career/goals/${encodeURIComponent(i.goalId)}` };
    default: return { name: "Tasks", href: "/home/tasks" };
  }
}

/** The row for bible.notes, without the owner. Null when there is no such passage. */
export function noteRow(i: VoiceItem, bookId: (index: number) => string) {
  const p = parsePassage(i.passage);
  if (!p) return null;
  return {
    book_id: bookId(p.b), chapter_num: p.c,
    verse_start: p.v || null, verse_end: p.v ? p.e || p.v : null,
    reference: passageLabel(p),
    content: i.title && !i.text.startsWith(i.title) ? `${i.title}\n\n${i.text}` : i.text,
  };
}

// ── Workouts ────────────────────────────────────────────────────────────────

export interface PlanLines {
  exercises: { name: string; sets: number; reps: number }[];
  cardio: { type: string; durationMin: number; distanceMiles?: number }[];
}
const SETS = /^(.*?)[\s,:-]+(\d{1,2})\s*(?:x|×|sets? of)\s*(\d{1,3})(?:\s*reps?)?$/i;
const MINUTES = /^(.*?)[\s,:-]+(\d{1,3})\s*min(?:ute)?s?(?:[\s,]+(\d{1,3}(?:\.\d+)?)\s*mi(?:les?)?)?$/i;

/** "Back Squat 4x5" and "Running 30 min 3 mi", one a line. A bare name is three sets of ten. */
export function planLines(text: string): PlanLines {
  const out: PlanLines = { exercises: [], cardio: [] };
  for (const line of text.split("\n").map((l) => l.replace(/^[-•*\s]+/, "").trim()).filter(Boolean).slice(0, 20)) {
    const c = line.match(MINUTES), s = line.match(SETS);
    if (c) out.cardio.push({ type: c[1].slice(0, 60), durationMin: Math.max(1, Number(c[2])), ...(c[3] ? { distanceMiles: Number(c[3]) } : {}) });
    else if (s) out.exercises.push({ name: s[1].slice(0, 60), sets: Math.max(1, Number(s[2])), reps: Math.max(1, Number(s[3])) });
    else out.exercises.push({ name: line.slice(0, 60), sets: 3, reps: 10 });
  }
  return out;
}

/** The JSON the workout page opens, before base64. ASCII only, because one of its readers uses atob. */
export function planJson(plan: PlanLines, musclesOf: (name: string) => string[]): string {
  const [first, ...rest] = plan.cardio;
  const payload = {
    exercises: plan.exercises.map((e) => ({ ...e, primary: musclesOf(e.name) })),
    ...(first ? { cardio: first } : {}),
    ...(rest.length ? { blocks: rest } : {}),
  };
  return JSON.stringify(payload).replace(/[\u0080-\uffff]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`);
}
