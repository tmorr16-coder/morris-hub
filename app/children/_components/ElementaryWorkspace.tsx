"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */

// A first grader's workspace, for the parents who run it.
//
// The school's week comes home on paper; this is where it lives once it has
// been photographed.
//
// The page answers one question first: what is left this week. Beside it are
// one box for giving a job and two lines on how it is going. Everything else
// is behind four rows (practice, school, routine and health, setup), and each
// of those opens on its own page with one section open at a time.
//
// It has been two bigger things before: a flat stack of thirteen open
// sections, then three tabs of folds with four shortcuts, a pin, an arranger
// and a finder above them. Both put everything on the page and left the parent
// to work out which part mattered tonight.
//
// Every tap here can be taken back: a word tapped by mistake, a "Did it",
// a dismissed exercise, a whole scanned document with everything it created.

import KidIpadPanel from "./KidIpadPanel";
import { MATH_SKILLS, PAGE_COUNTS } from "../_lib/workbook";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { LargeTitle, Cell, IconBadge, Icons, Chip, Sparkline } from "@/components/ios";
import type { ChildWorkspaceData, ChildActivity, ChildHealthNote } from "../_lib/children";
import type { Exercise, SchoolDate, ChildTask } from "../_lib/learning";
import { resourcesFor, STAPLES, KIND_LABEL } from "../_lib/resources";
import PathPanel from "./PathPanel";
import { Fold } from "./Fold";
import { TopicGroup } from "./TopicGroup";
import { WeekProgress, WeekList, type WeekItem } from "./WeekBoard";
import {
  logPractice, unlogPractice, setExerciseStatus, markWordPracticed, childDocumentUrls,
  deleteChildDocument, documentImpact, assignTask, deleteTask, reopenTask, rebuildFromDocument, resetWeekPractice, startNewWeek, undoNewWeek, assignPages,
  setPinnedChild, setExercisesStatus,
} from "../_lib/learning-actions";
import { planTonight, subjectOf, stale, SUBJECT_ORDER, type Subject } from "../_lib/practice";
import AddActivityForm from "./AddActivityForm";
import AddHealthNoteForm from "./AddHealthNoteForm";
import DocumentViewer from "./DocumentViewer";
import WeekLookback, { SourceChip } from "./WeekLookback";
import type { ChildDocument } from "../_lib/learning";

const CATEGORY_META: Record<string, { color: string; icon: React.ReactNode }> = {
  school: { color: "var(--ios-tint)", icon: <Icons.BookIcon /> },
  sports: { color: "var(--ios-green)", icon: <Icons.DumbbellIcon /> },
  church: { color: "#B565A7", icon: <Icons.HeartIcon /> },
  other: { color: "var(--ios-orange)", icon: <Icons.SparkleIcon /> },
};
/** What each page holds, in reading order. */
const PAGE_ORDER: Record<string, string[]> = {
  practice: ["spelling", "scripture", "practice", "path", "resources"],
  school: ["dates", "school", "progress", "papers", "docs", "past"],
  setup: ["ipad", "buddy"],
};
const DATE_KIND_LABEL: Record<SchoolDate["kind"], string> = { no_school: "No school", early_dismissal: "Early dismissal", field_trip: "Field trip", test: "Test", event: "Event", other: "" };
const FREQ_LABEL: Record<string, string> = { daily: "daily", three_a_week: "3× a week", weekly: "weekly", once: "once" };
const SUBJECT_COLOR: Record<string, string> = { spelling: "var(--ios-tint)", handwriting: "#B565A7", reading: "#5B6B9E", decoding: "#5B6B9E", math: "var(--ios-orange)", science: "var(--ios-green)", bible: "#8FA3DC", other: "#8E8E93" };

function fmtDate(iso: string, weekday = true): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", weekday ? { weekday: "short", month: "short", day: "numeric" } : { month: "short", day: "numeric" });
}
function daysUntil(iso: string): number {
  const today = new Date(); today.setHours(12, 0, 0, 0);
  return Math.round((new Date(`${iso}T12:00:00`).getTime() - today.getTime()) / 86_400_000);
}
function soon(iso: string): string {
  const d = daysUntil(iso);
  if (d === 0) return "Today";
  if (d === 1) return "Tomorrow";
  if (d < 7) return fmtDate(iso).split(",")[0];
  return fmtDate(iso, false);
}
function firstName(name: string): string {
  return name.split(" ")[0] || name;
}

/**
 * One findable thing. `text` is the haystack — everything worth matching on,
 * including words that never appear on screen (a subject key, a document's
 * summary), because a parent searching "math" should find the exercise whose
 * title only says "Count on from a number".
 */
interface Hit {
  key: string;
  title: string;
  sub?: string;
  /** Where the answer is. Absent means "open the section it lives in". */
  href?: string;
  text: string;
}

function hit(key: string, title: string, sub?: string | null, extra?: string | null, href?: string): Hit {
  return { key, title, sub: sub ?? undefined, href, text: [title, sub, extra].filter(Boolean).join(" ").toLowerCase() };
}

/**
 * Every word of the query has to appear somewhere in the haystack, in any
 * order. Substring rather than whole-word: a first grader's spelling list is
 * full of stems, and "spell" should find "spelling".
 */
function matches(hay: string, terms: string[]): boolean {
  return terms.every((t) => hay.includes(t));
}

const SUBJECT_LABEL: Record<string, string> = { spelling: "Spelling", handwriting: "Handwriting", reading: "Reading", decoding: "Decoding", math: "Math", science: "Science", bible: "Bible", other: "Other" };

interface SubjectTrend {
  subject: string;
  label: string;
  series: number[];       // percentages, oldest first
  latest: number;         // percentage
  latestText: string;     // "9/10"
  delta: number | null;   // vs the previous paper, in points
  count: number;
  lastOn: string | null;
}

/**
 * One line per subject, across every graded paper: the shape of the thing,
 * not the last number. A 9/10 in spelling and a 22/24 in decoding say nothing
 * next to each other; three spelling tests in a row say a great deal.
 */
function trendsBySubject(assessments: { subject: string; score: number | null; outOf: number | null; assessedOn: string | null }[]): SubjectTrend[] {
  const by = new Map<string, { pct: number; text: string; on: string }[]>();
  for (const a of assessments) {
    if (a.score == null || !a.outOf) continue;
    const arr = by.get(a.subject) ?? [];
    arr.push({ pct: Math.round((a.score / a.outOf) * 100), text: `${a.score}/${a.outOf}`, on: a.assessedOn ?? "" });
    by.set(a.subject, arr);
  }
  const out: SubjectTrend[] = [];
  for (const [subject, rows] of by) {
    rows.sort((x, y) => x.on.localeCompare(y.on));
    const last = rows[rows.length - 1];
    const prev = rows.length > 1 ? rows[rows.length - 2] : null;
    out.push({
      subject, label: SUBJECT_LABEL[subject] ?? subject, series: rows.map((r) => r.pct), latest: last.pct, latestText: last.text,
      delta: prev ? last.pct - prev.pct : null, count: rows.length, lastOn: last.on || null,
    });
  }
  // Weakest first: that is the one to look at.
  return out.sort((a, b) => a.latest - b.latest || (a.delta ?? 0) - (b.delta ?? 0));
}
function arrow(delta: number | null): { glyph: string; color: string } {
  if (delta == null) return { glyph: "", color: "var(--ios-label-3)" };
  if (delta > 2) return { glyph: "▲", color: "var(--ios-green)" };
  if (delta < -2) return { glyph: "▼", color: "var(--ios-red)" };
  return { glyph: "▶", color: "var(--ios-label-3)" };
}
function pctColor(p: number): string {
  return p >= 90 ? "var(--ios-green)" : p >= 75 ? "var(--ios-orange)" : "var(--ios-red)";
}

export default function ElementaryWorkspace({ data, viewerUserId }: { data: ChildWorkspaceData; viewerUserId: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const justSaved = params.get("saved") === "1";
  const [activities, setActivities] = useState<ChildActivity[]>(data.activities);
  const [healthNotes, setHealthNotes] = useState<ChildHealthNote[]>(data.healthNotes);
  const [exercises, setExercises] = useState<Exercise[]>(data.learning?.exercises ?? []);
  const [tasks, setTasks] = useState<ChildTask[]>(data.learning?.tasks ?? []);
  const [practiced, setPracticed] = useState<Record<string, number>>(data.learning?.spellingWeek?.practiced ?? {});
  const [tapStack, setTapStack] = useState<string[]>([]);
  const [openExercise, setOpenExercise] = useState<string | null>(null);
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [customTask, setCustomTask] = useState("");
  // Assigning pages: which kind, which skill, how many.
  const [pagesKind, setPagesKind] = useState<"math" | "spelling">("math");
  const [pagesSkill, setPagesSkill] = useState(2);
  const [pagesCount, setPagesCount] = useState<number>(10);
  const [notice, setNotice] = useState<{ text: string; undo?: () => void; ms: number; at: number } | null>(null);
  const [viewer, setViewer] = useState<{ title: string; urls: string[]; page?: number } | null>(null);
  // "current", or the Monday of a past week being read back.
  const [weekView, setWeekView] = useState<string>("current");
  const [openPaper, setOpenPaper] = useState<string | null>(null);
  // Sections whose full list has been asked for; the rest show their first few.
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const showAll = (id: string) => setExpanded((e) => new Set(e).add(id));
  const LIST_CAP = 6;
  // Which page: nothing for the week, or one of the four areas. It lives in
  // the address, so Back works and a link can point at a section.
  const see = params.get("see");
  const at = params.get("at");
  const [openSec, setOpenSec] = useState<{ page: string; id: string | null } | null>(null);
  const weekScroll = useRef(0);
  const [query, setQuery] = useState("");          // what Find runs on
  const [liveQuery, setLiveQuery] = useState("");  // what is in the box
  const [finding, setFinding] = useState(false);
  // The first letter used to replace the whole screen with results. Find now
  // waits for two characters and a quarter-second pause.
  useEffect(() => {
    const t = setTimeout(() => setQuery(liveQuery), 250);
    return () => clearTimeout(t);
  }, [liveQuery]);
  const [pinned, setPinned] = useState(data.pinnedToToday);
  const [pending, start] = useTransition();
  const db = createClient() as any;
  const L = data.learning;
  const week = L?.spellingWeek ?? null;
  const kid = firstName(data.name);

  // A page opens at its top, or at the section that was asked for; the week
  // comes back where it was left.
  useEffect(() => {
    const scroller = document.querySelector(".ios-scroll");
    if (at) document.getElementById(at)?.scrollIntoView({ block: "start" });
    else scroller?.scrollTo(0, see ? 0 : weekScroll.current);
  }, [see, at]);

  // Each notice owns its own timeout: a new one replaces the old because the
  // effect's cleanup runs first. `at` makes every call a distinct value, so
  // saying the same thing twice still restarts the clock.
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), notice.ms);
    return () => clearTimeout(t);
  }, [notice]);
  const say = useCallback((text: string, undo?: () => void, ms = 8000) => {
    setNotice({ text, undo, ms, at: Date.now() });
  }, []);

  async function complete(id: string) {
    setActivities((prev) => prev.map((a) => (a.id === id ? { ...a, completed: true } : a)));
    await db.schema("hub").from("child_activities").update({ completed: true }).eq("id", id);
  }
  async function resolveNote(id: string) {
    setHealthNotes((prev) => prev.map((h) => (h.id === id ? { ...h, resolved: true } : h)));
    await db.schema("hub").from("child_health_notes").update({ resolved: true }).eq("id", id);
  }

  // ── Practice, with undo ─────────────────────────────────────────────────
  function toggleDone(ex: Exercise) {
    if (ex.doneToday) {
      setExercises((prev) => prev.map((e) => (e.id === ex.id ? { ...e, doneToday: false, streak: Math.max(0, e.streak - 1) } : e)));
      start(async () => { await unlogPractice(data.childId, ex.id); });
    } else {
      setExercises((prev) => prev.map((e) => (e.id === ex.id ? { ...e, doneToday: true, streak: e.streak + 1 } : e)));
      start(async () => { await logPractice(data.childId, ex.id); });
    }
  }
  function dismiss(ex: Exercise, status: "done" | "dismissed") {
    setExercises((prev) => prev.filter((e) => e.id !== ex.id));
    setOpenExercise(null);
    start(async () => { await setExerciseStatus(data.childId, ex.id, status); });
    say(status === "done" ? `“${ex.title}” retired as mastered.` : `“${ex.title}” removed.`, () => {
      setExercises((prev) => [ex, ...prev]);
      start(async () => { await setExerciseStatus(data.childId, ex.id, "active"); });
    });
  }
  function tapWord(word: string) {
    if (!week) return;
    setPracticed((p) => ({ ...p, [word]: (p[word] ?? 0) + 1 }));
    setTapStack((s) => [...s, word]);
    start(async () => { await markWordPracticed(data.childId, week.id, word, 1); });
  }
  function undoTap() {
    if (!week || tapStack.length === 0) return;
    const word = tapStack[tapStack.length - 1];
    setTapStack((s) => s.slice(0, -1));
    setPracticed((p) => { const n = { ...p }; if ((n[word] ?? 0) <= 1) delete n[word]; else n[word] -= 1; return n; });
    start(async () => { await markWordPracticed(data.childId, week.id, word, -1); });
  }

  // ── Sending things to the child's screen ────────────────────────────────
  function sendExercise(ex: Exercise) {
    start(async () => {
      const r = await assignTask({
        childId: data.childId, kind: "exercise", exerciseId: ex.id, title: ex.title,
        instructions: ex.steps, payload: { steps: ex.steps, minutes: ex.minutes },
      });
      if (r.error) { say(`Couldn't send: ${r.error}`); return; }
      if (r.id) {
        setSent((s) => new Set(s).add(ex.id));
        setTasks((t) => [{ id: r.id!, kind: "exercise", exerciseId: ex.id, title: ex.title, instructions: ex.steps, payload: { steps: ex.steps, minutes: ex.minutes }, assignedOn: new Date().toISOString().slice(0, 10), dueOn: null, completedAt: null, stars: 0, childNote: null }, ...t]);
        say(`Sent “${ex.title}” to ${kid}'s screen.`);
      }
    });
  }
  function sendWords() {
    if (!week) return;
    const words = [...week.words, ...week.sightWords];
    start(async () => {
      const r = await assignTask({
        childId: data.childId, kind: "spelling", title: `Practice this week's words${week.pattern ? ` — ${week.pattern}` : ""}`,
        instructions: "Listen to each word, then spell it.", payload: { words },
      });
      if (r.error) { say(`Couldn't send: ${r.error}`); return; }
      if (r.id) {
        setSent((s) => new Set(s).add("words"));
        setTasks((t) => [{ id: r.id!, kind: "spelling", exerciseId: null, title: "Practice this week's words", instructions: null, payload: { words }, assignedOn: new Date().toISOString().slice(0, 10), dueOn: null, completedAt: null, stars: 0, childNote: null }, ...t]);
        say(`Sent ${words.length} words to ${kid}'s screen.`);
      }
    });
  }
  function sendCustom() {
    const title = customTask.trim();
    if (!title) return;
    setCustomTask("");
    start(async () => {
      const r = await assignTask({ childId: data.childId, kind: "custom", title });
      if (r.error) { say(`Couldn't send: ${r.error}`); setCustomTask(title); return; }
      if (r.id) {
        setTasks((t) => [{ id: r.id!, kind: "custom", exerciseId: null, title, instructions: null, payload: {}, assignedOn: new Date().toISOString().slice(0, 10), dueOn: null, completedAt: null, stars: 0, childNote: null }, ...t]);
        say(`Sent “${title}” to ${kid}'s screen.`);
      }
    });
  }
  /** Set specific pages for the pencil: one math skill and how many, or this week's words. */
  function sendPages() {
    const words = week ? [...week.words, ...week.sightWords] : [];
    const spec = pagesKind === "math" ? { kind: "math" as const, skill: pagesSkill, count: pagesCount } : { kind: "spelling" as const, words };
    if (spec.kind === "spelling" && words.length === 0) { say("There are no spelling words for this week yet."); return; }
    start(async () => {
      const r = await assignPages(data.childId, spec);
      if (r.error || !r.id) { say(`Couldn't assign: ${r.error ?? "try again"}`); return; }
      setTasks((t) => [{ id: r.id!, kind: "custom", exerciseId: null, title: r.title ?? "Pages", instructions: null, payload: { pages: spec }, assignedOn: new Date().toISOString().slice(0, 10), dueOn: null, completedAt: null, stars: 0, childNote: null }, ...t]);
      say(`Assigned “${r.title}” to ${kid}.`);
    });
  }

  function removeTask(t: ChildTask) {
    setTasks((prev) => prev.filter((x) => x.id !== t.id));
    start(async () => { await deleteTask(data.childId, t.id); });
  }
  function reopen(t: ChildTask) {
    setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, completedAt: null, stars: 0 } : x)));
    start(async () => { await reopenTask(data.childId, t.id); });
  }

  // ── Documents ───────────────────────────────────────────────────────────
  // Every page, stacked, in the app. The first version opened only the first
  // page's link in a new tab.
  async function openDocument(id: string, title: string, page?: number) {
    const r = await childDocumentUrls(data.childId, id);
    if (r.error) { say(r.error); return; }
    if (!r.urls || r.urls.length === 0) { say("No pages were stored for this document. Scan it again from the camera and they will be kept."); return; }
    setViewer({ title, urls: r.urls, page });
  }
  const openDoc = (doc: ChildDocument, page?: number) => openDocument(doc.id, doc.title, page);
  async function rebuildDocument(id: string, title: string, kind: string) {
    const ok = window.confirm(`Rebuild the plan from “${title}” without re-reading it?\n\nEverything it created is removed and made again from the stored read, with every recommended exercise back in${kind === "newsletter" ? ", and its dates and the spelling test back on Today" : ""}. Practice taps and “Did it” logs for its exercises start over.`);
    if (!ok) return;
    const r = await rebuildFromDocument(data.childId, id);
    if (r.error) { say(r.error); return; }
    say(`Rebuilt from “${title}”: ${r.exercises} exercise${r.exercises === 1 ? "" : "s"}${r.todos ? `, ${r.todos} to-dos` : ""}${r.reminders ? `, ${r.reminders} reminders` : ""}.`);
    router.refresh();
  }
  /**
   * Put last week away. Archives exercises from earlier newsletters, clears
   * jobs on the child's screen that were never finished, and checks off the
   * household to-dos those newsletters made — with Undo, because it touches
   * three lists at once. Happens by itself when a newer newsletter is kept.
   */
  async function newWeek() {
    const ok = window.confirm(`Start a new week for ${kid}? Practice, unfinished jobs and to-dos from earlier newsletters are put away, so only the newest week shows. Nothing is deleted, and you can undo it.`);
    if (!ok) return;
    const r = await startNewWeek(data.childId);
    if (r.error || !r.rolledOver) { say(r.error ?? "Could not start a new week."); return; }
    const ro = r.rolledOver;
    const n = ro.exerciseIds.length + ro.taskIds.length + ro.todoIds.length;
    const keep = new Set(ro.exerciseIds);
    setExercises((prev) => prev.filter((e) => !keep.has(e.id)));
    say(
      n === 0 ? `Already on the newest week (${r.keptTitle}).` : `New week: put away ${ro.exerciseIds.length} exercise${ro.exerciseIds.length === 1 ? "" : "s"}, ${ro.taskIds.length} job${ro.taskIds.length === 1 ? "" : "s"} and ${ro.todoIds.length} to-do${ro.todoIds.length === 1 ? "" : "s"}.`,
      n === 0 ? undefined : async () => { await undoNewWeek(data.childId, ro); router.refresh(); },
      12000,
    );
    router.refresh();
  }

  async function resetPractice() {
    const ok = window.confirm("Reset this week's practice? Word taps go back to zero and “Did it” marks from the last seven days are cleared. Documents and exercises stay.");
    if (!ok) return;
    const r = await resetWeekPractice(data.childId);
    if (r.error) { say(r.error); return; }
    setPracticed({}); setTapStack([]);
    setExercises((prev) => prev.map((e) => ({ ...e, doneToday: false, streak: 0, doneDates: [] })));
    say("Practice reset for the week.");
    router.refresh();
  }
  async function removeDocument(id: string, title: string) {
    const im = await documentImpact(data.childId, id);
    const parts = [
      im.exercises ? `${im.exercises} exercise${im.exercises === 1 ? "" : "s"}` : null,
      im.assessments ? `${im.assessments} score${im.assessments === 1 ? "" : "s"}` : null,
      im.spellingWeeks ? "this week's spelling list" : null,
      im.todos ? `${im.todos} to-do${im.todos === 1 ? "" : "s"}` : null,
      im.reminders ? `${im.reminders} reminder${im.reminders === 1 ? "" : "s"}` : null,
    ].filter(Boolean);
    const ok = window.confirm(`Delete “${title}”?${parts.length ? `\n\nThis also removes everything it created: ${parts.join(", ")}.` : ""}`);
    if (!ok) return;
    const r = await deleteChildDocument(data.childId, id);
    if (r.error) { say(r.error); return; }
    say(`Deleted “${title}” and what it created.`);
    router.refresh();
  }

  const today = activities.filter((a) => !a.completed);
  const done = activities.filter((a) => a.completed);
  const openNotes = healthNotes.filter((h) => !h.resolved);

  const trends = trendsBySubject(L?.assessments ?? []);
  const watch = trends[0] ?? null;
  const wordsPracticed = week ? week.words.filter((w) => (practiced[w] ?? 0) > 0).length : 0;
  const totalWords = week ? week.words.length + week.sightWords.length : 0;
  const allWordsPracticed = week ? [...week.words, ...week.sightWords].every((w) => (practiced[w] ?? 0) > 0) : false;
  const newsletter = L?.latestNewsletter;
  const nx = newsletter?.extracted;

  // ── Weeks on file ───────────────────────────────────────────────────────
  // Every week anything was sent home, Monday-keyed, newest first. The strip
  // above the sections lets a parent read a past week back: the verse two
  // weeks ago, the paper that came home then, and the page it came from.
  const mondayOf = (iso: string) => {
    const d = new Date(`${iso}T12:00:00Z`);
    const shift = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - shift);
    return d.toISOString().slice(0, 10);
  };
  const addDays = (iso: string, n: number) => new Date(new Date(`${iso}T12:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
  const thisMonday = mondayOf(new Date().toISOString().slice(0, 10));
  const docById = new Map<string, ChildDocument>((L?.documents ?? []).map((d) => [d.id, d]));
  const docWeek = (d: ChildDocument) => mondayOf(d.weekStart ?? d.docDate ?? d.createdAt.slice(0, 10));
  const weekSet = new Set<string>();
  for (const d of L?.documents ?? []) weekSet.add(docWeek(d));
  for (const w of L?.spellingWeeks ?? []) weekSet.add(mondayOf(w.weekStart));
  for (const a of L?.assessments ?? []) if (a.assessedOn) weekSet.add(mondayOf(a.assessedOn));
  weekSet.delete(thisMonday);
  const pastWeeks = [...weekSet].filter((w) => w < thisMonday).sort((a, b) => b.localeCompare(a)).slice(0, 12);
  const lookback = weekView !== "current" ? (() => {
    const ws = weekView, we = addDays(ws, 6);
    const docsIn = (L?.documents ?? []).filter((d) => docWeek(d) === ws);
    const docIds = new Set(docsIn.map((d) => d.id));
    return {
      weekStart: ws, weekEnd: we,
      spelling: (L?.spellingWeeks ?? []).find((w) => mondayOf(w.weekStart) === ws) ?? null,
      newsletter: docsIn.find((d) => d.kind === "newsletter") ?? null,
      docs: docsIn,
      assessments: (L?.assessments ?? []).filter((a) => (a.assessedOn ? mondayOf(a.assessedOn) === ws : a.documentId != null && docIds.has(a.documentId))),
      exercises: (L?.exercises ?? []).filter((e) => e.documentId != null && docIds.has(e.documentId)),
    };
  })() : null;
  const sourceOf = (id: string | null | undefined) => (id ? docById.get(id) ?? null : null);
  const isGuardian = data.viewerIsGuardian;

  // ── Which document this week is built from ──────────────────────────────
  // The week is the newest newsletter on file. When nothing newer has been
  // read, that newsletter can be weeks old and still fill "This week", which
  // read as old work blended into the current week. So the source is named,
  // dated and aged at the top, the heading stops calling it "this week" once
  // it is not, and anything that arrived later without a newsletter in it is
  // pointed out, because that is usually where the missing week went.
  const sourceWeek = newsletter ? docWeek(newsletter) : null;
  const weeksBehind = sourceWeek ? Math.max(0, Math.round((Date.parse(`${thisMonday}T12:00:00Z`) - Date.parse(`${sourceWeek}T12:00:00Z`)) / (7 * 86_400_000))) : null;
  const sourceStale = weeksBehind !== null && weeksBehind >= 2;
  const newerArrivals = (L?.documents ?? [])
    .filter((d) => d.kind !== "newsletter" && d.kind !== "graded_work" && newsletter && d.createdAt > newsletter.createdAt)
    .slice(0, 2);
  const weekSource = newsletter ? (
    <div style={{ padding: "0 var(--ios-gutter) 8px", display: "grid", gap: 6 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <span className="ios-caption" style={{ color: "var(--ios-label-3)" }}>Built from</span>
        <SourceChip doc={newsletter} onOpen={openDoc} />
        <span className="ios-caption" style={{ color: sourceStale ? "var(--ios-orange)" : "var(--ios-label-3)", fontWeight: sourceStale ? 700 : 400 }}>
          {sourceWeek ? `week of ${fmtDate(sourceWeek, false)}` : ""}{weeksBehind === 0 ? " · this week" : weeksBehind === 1 ? " · last week" : weeksBehind ? ` · ${weeksBehind} weeks ago` : ""}
        </span>
      </div>
      {sourceStale && (
        <div className="ios-footnote" style={{ background: "var(--ios-fill)", borderRadius: 10, padding: "8px 10px", color: "var(--ios-label)", lineHeight: 1.45 }}>
          No newer newsletter has been read, so this is the latest week on file, not this week.
          {newerArrivals[0] ? <> The newest arrival, <strong>{newerArrivals[0].title}</strong>, had no newsletter in it{newerArrivals[0].filePaths.length === 0 ? " (no pages were attached that could be read)" : ""}.</> : null}
          {isGuardian && <> <Link href={`/children/${data.childId}/import`} style={{ color: "var(--ios-tint)", fontWeight: 600 }}>Add this week&rsquo;s newsletter</Link> as a photo or PDF, or forward the email again (Word attachments are read from email).</>}
        </div>
      )}
    </div>
  ) : null;

  // ── The week's standing work ────────────────────────────────────────────
  // Scripture and memory work come home every week in the same three shapes.
  // They used to be three subtitle lines inside "This week at school", eight
  // sections down; they are the most repeated thing the school asks for, so
  // they get a section and a place in the checklist.
  const scripture = [
    nx?.memory_verse ? { key: "verse", label: "Memory verse", text: nx.memory_verse } : null,
    nx?.recitation ? { key: "recitation", label: "Recitation", text: nx.recitation } : null,
    nx?.read_aloud ? { key: "readaloud", label: "Read aloud", text: nx.read_aloud } : null,
  ].filter(Boolean) as { key: string; label: string; text: string }[];

  const requests = (nx?.parent_requests ?? []) as string[];

  /** The task a titled item was sent as, if it was. Titles are fixed strings. */
  const taskByTitle = (title: string) => tasks.find((t) => t.title === title) ?? null;

  function sendTitled(title: string, text: string | null, kind: "reading" | "custom") {
    start(async () => {
      const r = await assignTask({ childId: data.childId, kind, title, instructions: text });
      if (r.error) { say(`Couldn't send: ${r.error}`); return; }
      if (r.id) {
        setTasks((t) => [{ id: r.id!, kind, exerciseId: null, title, instructions: text, payload: {}, assignedOn: new Date().toISOString().slice(0, 10), dueOn: null, completedAt: null, stars: 0, childNote: null }, ...t]);
        say(`Sent “${title}” to ${kid}'s screen.`);
      }
    });
  }

  // ── Practice: tonight, and the rest by subject ──────────────────────────
  // 81 exercises under 78 free-text skills was a backlog, not a plan. The
  // planner in ../_lib/practice.ts picks tonight — a few things, dealt across
  // subjects, about twenty minutes — and everything else is browsable by
  // subject, shut, with a way to archive what has sat unpracticed.
  const todayIso = new Date().toISOString().slice(0, 10);
  const plan = planTonight(exercises, todayIso, 4);
  const tonightIds = new Set(plan.tonight.map((e) => e.id));
  const bySubject = new Map<Subject, Exercise[]>();
  for (const ex of exercises) {
    const sub = subjectOf(ex.skill, ex.title);
    bySubject.set(sub, [...(bySubject.get(sub) ?? []), ex]);
  }
  const staleOnes = stale(exercises, todayIso);
  const [confirmArchive, setConfirmArchive] = useState(false);
  function archive(ids: string[], what: string) {
    const removed = exercises.filter((e) => ids.includes(e.id));
    setExercises((prev) => prev.filter((e) => !ids.includes(e.id)));
    setConfirmArchive(false);
    start(async () => {
      const r = await setExercisesStatus(data.childId, ids, "dismissed");
      if (r.error) { setExercises((prev) => [...removed, ...prev]); say(`Couldn't archive: ${r.error}`); return; }
      say(`Archived ${what}.`, () => {
        setExercises((prev) => [...removed, ...prev]);
        start(async () => { await setExercisesStatus(data.childId, ids, "active"); });
      }, 12_000);
    });
  }

  // ── The checklist ───────────────────────────────────────────────────────
  // Everything owed this week, from four tables, in the order a parent works
  // through it: words, scripture, the practice the papers argued for, then
  // whatever was sent by hand.
  const weekItems: WeekItem[] = [];
  const claimedTaskIds = new Set<string>();

  if (week && totalWords > 0) {
    const wordTask = tasks.find((t) => t.kind === "spelling");
    if (wordTask) claimedTaskIds.add(wordTask.id);
    weekItems.push({
      key: "spelling",
      group: "Words",
      label: "Spelling words",
      detail: [week.pattern, week.testOn ? `test ${soon(week.testOn)}` : null].filter(Boolean).join(", ") || null,
      progress: { done: wordsPracticed + week.sightWords.filter((w) => (practiced[w] ?? 0) > 0).length, total: totalWords },
      done: allWordsPracticed,
      section: "spelling",
      action: isGuardian ? { label: sent.has("words") || wordTask ? "Sent" : "Send", run: sendWords, disabled: sent.has("words") || !!wordTask, muted: sent.has("words") || !!wordTask } : null,
    });
  }

  for (const sc of scripture) {
    const t = taskByTitle(sc.label);
    if (t) claimedTaskIds.add(t.id);
    weekItems.push({
      key: sc.key,
      group: "Scripture and memory",
      label: sc.label,
      detail: sc.text,
      done: !!t?.completedAt,
      section: "scripture",
      action: isGuardian ? { label: t ? (t.completedAt ? "Done" : "Sent") : "Send", run: () => sendTitled(sc.label, sc.text, "reading"), disabled: !!t, muted: !!t } : null,
    });
  }

  for (const ex of plan.tonight) {
    const t = tasks.find((x) => x.exerciseId === ex.id);
    if (t) claimedTaskIds.add(t.id);
    weekItems.push({
      key: `ex-${ex.id}`,
      group: "Practice",
      label: ex.title,
      detail: [ex.minutes ? `${ex.minutes} min` : null, FREQ_LABEL[ex.frequency], ex.streak > 0 ? `${ex.streak}-day streak` : null].filter(Boolean).join(", "),
      done: ex.doneToday,
      section: "practice",
      action: { label: ex.doneToday ? "Done" : "Did it", run: () => toggleDone(ex), disabled: pending, muted: ex.doneToday },
    });
  }

  for (const r of requests) {
    const t = taskByTitle(r);
    if (t) claimedTaskIds.add(t.id);
    weekItems.push({
      key: `req-${r}`,
      group: "Asked by the teacher",
      label: r,
      detail: "Asked for in the newsletter",
      done: !!t?.completedAt,
      action: isGuardian ? { label: t ? (t.completedAt ? "Done" : "Sent") : "Send", run: () => sendTitled(r, null, "custom"), disabled: !!t, muted: !!t } : null,
    });
  }

  // Anything a parent typed in by hand, and anything sent that the sections
  // above did not already account for.
  for (const t of tasks) {
    if (claimedTaskIds.has(t.id)) continue;
    weekItems.push({
      key: `task-${t.id}`,
      group: "Sent by hand",
      label: t.title,
      detail: t.completedAt ? null : `On ${kid}'s screen`,
      done: !!t.completedAt,
      action: isGuardian
        ? t.completedAt
          ? { label: "Undo", run: () => reopen(t), muted: true }
          : { label: "Remove", run: () => removeTask(t), muted: true }
        : null,
    });
  }

  // ── Resources ───────────────────────────────────────────────────────────
  const resourceSections = resourcesFor([
    ...exercises.map((e) => `${e.skill ?? ""} ${e.title}`),
    ...trends.map((t) => t.subject),
    week?.pattern,
    week ? "spelling" : null,
    scripture.length > 0 ? "scripture memory verse" : null,
    ...(nx?.academics ?? []).map((a) => `${a.subject} ${a.topics.join(" ")}`),
  ]);

  const kidHref = `/children/${data.childId}/kid`;

  // ── The sections ────────────────────────────────────────────────────────
  // Built as data so that each page can take its own, and Find can search them
  // all.
  type Area = "week" | "give" | "practice" | "school" | "care" | "setup";
  interface Section {
    id: string;
    title: string;
    count?: number | string;
    summary?: string;
    accessory?: React.ReactNode;
    body: React.ReactNode;
    /** Plain text for Find. A section with none is simply never a result. */
    search?: Hit[];
    /** Which page the section lives on. */
    area: Area;
  }
  const sections: Section[] = [];

  sections.push({
    id: "week",
    area: "week",
    title: "This week",
    search: weekItems.map((it) => hit(`w-${it.key}`, it.label, it.detail, `${it.group} ${it.done ? "done" : "to do"}`)),
    body: null,
  });

  if (week) {
    const practicedCount = wordsPracticed + week.sightWords.filter((w) => (practiced[w] ?? 0) > 0).length;
    sections.push({
      id: "spelling",
      area: "practice",
      title: "Spelling this week",
      count: `${practicedCount}/${totalWords}`,
      accessory: <div style={{ padding: "0 var(--ios-gutter) 6px", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><span className="ios-caption" style={{ color: "var(--ios-label-3)" }}>Week of {fmtDate(week.weekStart, false)}</span><SourceChip doc={sourceOf(week.documentId)} onOpen={openDoc} /></div>,
      summary: `${week.pattern ?? `${totalWords} words`}${week.testOn ? `, test ${soon(week.testOn)}` : ""}.`,
      search: [
        ...(week.pattern ? [hit("sp-pattern", week.pattern, week.testOn ? `Test ${fmtDate(week.testOn)}` : null, "spelling pattern")] : []),
        ...week.words.map((w) => hit(`sp-${w}`, w, (practiced[w] ?? 0) > 0 ? `Practiced ${practiced[w]}×` : "Not practiced yet", "spelling word")),
        ...week.sightWords.map((w) => hit(`sw-${w}`, w, "Sight word", "spelling sight word")),
      ],
      body: (
        <>
          <div className="ios-list" style={{ margin: "0 var(--ios-gutter)" }}>
            {week.pattern && <Cell chevron={false} title={week.pattern} subtitle={week.testOn ? `Test ${fmtDate(week.testOn)}` : undefined} />}
            <div style={{ padding: "10px 16px 6px", display: "flex", flexWrap: "wrap", gap: 6 }}>
              {week.words.map((w) => {
                const n = practiced[w] ?? 0;
                return <Chip key={w} small selected={n > 0} onClick={() => tapWord(w)}>{w}{n > 1 ? ` ×${n}` : ""}</Chip>;
              })}
              {week.sightWords.map((w) => <Chip key={`s-${w}`} small selected onClick={() => tapWord(w)}>{w}{(practiced[w] ?? 0) > 1 ? ` ×${practiced[w]}` : ""}</Chip>)}
            </div>
            <div style={{ display: "flex", gap: 14, padding: "4px 16px 12px", alignItems: "center", flexWrap: "wrap" }}>
              {tapStack.length > 0 && <button type="button" className="ios-btn--plain" onClick={undoTap} style={{ color: "var(--ios-label-2)" }}>Undo last tap ({tapStack[tapStack.length - 1]})</button>}
              {isGuardian && <button type="button" className="ios-btn--plain" disabled={sent.has("words")} onClick={sendWords} style={{ color: sent.has("words") ? "var(--ios-green)" : "var(--ios-tint)", fontWeight: 600 }}>{sent.has("words") ? `Sent to ${kid}` : `Send the words to ${kid}'s screen`}</button>}
              {isGuardian && <button type="button" className="ios-btn--plain" onClick={resetPractice} style={{ color: "var(--ios-label-3)", fontSize: 13 }}>Reset</button>}
            </div>
          </div>
          <p className="ios-group-footer ios-footnote">Tap a word each time you practice it together. Sight words are already in color.</p>
        </>
      ),
    });
  }

  if (scripture.length > 0) {
    sections.push({
      id: "scripture",
      area: "practice",
      title: "Scripture this week",
      count: scripture.length,
      accessory: <div style={{ padding: "0 var(--ios-gutter) 6px", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>{newsletter?.weekStart && <span className="ios-caption" style={{ color: "var(--ios-label-3)" }}>Week of {fmtDate(newsletter.weekStart, false)}</span>}<SourceChip doc={newsletter} onOpen={openDoc} /></div>,
      summary: scripture.map((sc) => sc.label).join(", ") + ".",
      search: scripture.map((sc) => hit(`sc-${sc.key}`, sc.label, sc.text, "scripture memory verse recitation")),
      body: (
        <>
          <div className="ios-list" style={{ margin: "0 var(--ios-gutter)" }}>
            {scripture.map((sc) => {
              const t = taskByTitle(sc.label);
              return (
                <Cell
                  key={sc.key}
                  chevron={false}
                  title={sc.label}
                  subtitle={<span style={{ whiteSpace: "pre-wrap", lineHeight: 1.45 }}>{sc.text}</span>}
                  trailing={isGuardian ? (
                    <button type="button" className="ios-btn--plain" disabled={!!t} onClick={() => sendTitled(sc.label, sc.text, "reading")} style={{ color: t?.completedAt ? "var(--ios-green)" : t ? "var(--ios-label-3)" : "var(--ios-tint)", fontWeight: 600, whiteSpace: "nowrap" }}>
                      {t?.completedAt ? "Done ✓" : t ? "Sent" : "Send"}
                    </button>
                  ) : undefined}
                />
              );
            })}
          </div>
          <p className="ios-group-footer ios-footnote">Send one and Buddy reads it aloud.</p>
        </>
      ),
    });
  }

  if (L) {
    const renderExercise = (ex: Exercise, i: number) => {
      const openEx = openExercise === ex.id;
      const sub = subjectOf(ex.skill, ex.title);
      return (
        <div key={ex.id} style={{ borderTop: i === 0 ? undefined : "1px solid var(--ios-separator)" }}>
          <div className="line" style={{ padding: "9px 16px" }}>
            <button type="button" className="line-main" aria-expanded={openEx} onClick={() => setOpenExercise(openEx ? null : ex.id)}>
              <b>{ex.title}</b>
              <small>{[sub, ex.minutes ? `${ex.minutes} min` : null, FREQ_LABEL[ex.frequency], ex.streak > 0 ? `${ex.streak}-day streak` : null].filter(Boolean).join(", ")}</small>
            </button>
            <button type="button" className="text-btn" disabled={pending} aria-label={`${ex.doneToday ? "Done" : "Did it"}: ${ex.title}`} onClick={() => toggleDone(ex)} style={ex.doneToday ? { color: "var(--ios-label-2)" } : undefined}>{ex.doneToday ? "Done" : "Did it"}</button>
          </div>
          {openEx && (
            <div style={{ padding: "4px 16px 14px 16px", borderTop: "1px solid var(--ios-separator)" }}>
              {ex.rationale && <div className="ios-footnote" style={{ color: "var(--ios-label-2)", margin: "8px 0 4px" }}>{ex.rationale}</div>}
              {ex.skill && <div className="ios-caption" style={{ color: "var(--ios-label-3)",  margin: "8px 0 4px" }}>{ex.skill}</div>}
              {ex.steps && <div className="ios-subhead" style={{ whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{ex.steps}</div>}
              {ex.materials && <div className="ios-caption" style={{ color: "var(--ios-label-2)", marginTop: 8 }}>Have ready: {ex.materials}</div>}
              {sourceOf(ex.documentId) && <div style={{ marginTop: 8 }}><SourceChip doc={sourceOf(ex.documentId)} onOpen={openDoc} /></div>}
              <div style={{ display: "flex", gap: 14, marginTop: 10, flexWrap: "wrap" }}>
                {isGuardian && <button type="button" className="ios-btn--plain" disabled={sent.has(ex.id)} onClick={() => sendExercise(ex)} style={{ color: sent.has(ex.id) ? "var(--ios-green)" : "var(--ios-tint)", fontWeight: 700 }}>{sent.has(ex.id) ? `Sent to ${kid} ✓` : `Send to ${kid}'s screen`}</button>}
                <button type="button" className="ios-btn--plain" onClick={() => dismiss(ex, "done")} style={{ color: "var(--ios-label-2)" }}>Mastered</button>
                <button type="button" className="ios-btn--plain" onClick={() => dismiss(ex, "dismissed")} style={{ color: "var(--ios-label-3)" }}>Archive</button>
              </div>
            </div>
          )}
        </div>
      );
    };
    const left = plan.tonight.length - plan.doneTonight;
    sections.push({
      id: "practice",
      area: "practice",
      title: "Practice exercises",
      count: plan.tonight.length ? `${plan.doneTonight}/${plan.tonight.length}` : undefined,
      summary: exercises.length === 0 ? "Nothing planned yet." : plan.tonight.length === 0 ? "Nothing owed tonight." : left === 0 ? "Tonight is done." : `${left} to do, about ${plan.minutes} min, ${exercises.length} on file.`,
      search: exercises.map((ex) => hit(`ex-${ex.id}`, ex.title, ex.rationale, `${subjectOf(ex.skill, ex.title)} ${ex.skill ?? ""} ${ex.steps ?? ""} ${ex.materials ?? ""} ${FREQ_LABEL[ex.frequency]}`)),
      body: (
        <>
          {/* Tonight */}
          <div className="ios-list" style={{ margin: "0 var(--ios-gutter)" }}>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, padding: "10px 16px 4px" }}>
              <span className="ios-caption" style={{ color: "var(--ios-label-2)",  fontWeight: 700 }}>Tonight</span>
              <span className="ios-caption ios-num" style={{ color: "var(--ios-label-3)", fontWeight: 700 }}>{plan.tonight.length ? `${plan.tonight.length} · about ${plan.minutes} min` : "—"}</span>
            </div>
            {plan.tonight.length === 0 ? (
              <div className="ios-footnote" style={{ color: "var(--ios-label-2)", padding: "6px 16px 14px" }}>
                {exercises.length === 0 ? "Nothing planned yet. Photograph a graded paper and the plan is proposed from the teacher's marks." : "Nothing is owed tonight. Everything on file is below, by subject."}
              </div>
            ) : plan.tonight.map((ex, i) => renderExercise(ex, i))}
          </div>

          {/* Also due */}
          {plan.alsoDue.length > 0 && (
            <div className="ios-list" style={{ margin: "10px var(--ios-gutter) 0", overflow: "hidden", padding: 0 }}>
              <TopicGroup storageKey={`ch-topic-prac-${data.childId}-also`} title="Also due, not picked tonight" done={0} total={plan.alsoDue.length} first defaultOpen={false}>
                {plan.alsoDue.slice(0, 12).map((ex, i) => renderExercise(ex, i))}
                {plan.alsoDue.length > 12 && <div className="ios-caption" style={{ color: "var(--ios-label-3)", padding: "8px 16px 12px" }}>and {plan.alsoDue.length - 12} more under their subjects below</div>}
              </TopicGroup>
            </div>
          )}

          {/* Everything, by subject */}
          {exercises.length > plan.tonight.length && (
            <>
              <div className="ios-caption" style={{ color: "var(--ios-label-3)",  fontWeight: 700, margin: "16px var(--ios-gutter) 4px" }}>Everything on file, by subject</div>
              <div className="ios-list" style={{ margin: "0 var(--ios-gutter)", overflow: "hidden", padding: 0 }}>
                {SUBJECT_ORDER.filter((sub) => bySubject.has(sub)).map((sub, gi) => {
                  const list = bySubject.get(sub)!;
                  return (
                    <TopicGroup key={sub} storageKey={`ch-topic-prac-${data.childId}-${sub}`} title={sub} done={list.filter((e) => e.doneToday).length} total={list.length} first={gi === 0} defaultOpen={false}>
                      {[...list].sort((x, y) => Number(tonightIds.has(y.id)) - Number(tonightIds.has(x.id)) || Number(y.doneToday) - Number(x.doneToday) || y.createdAt.localeCompare(x.createdAt)).map((ex, i) => renderExercise(ex, i))}
                    </TopicGroup>
                  );
                })}
              </div>
            </>
          )}

          {/* Tidy up */}
          {isGuardian && staleOnes.length >= 5 && (
            <div style={{ margin: "12px var(--ios-gutter) 0", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              {!confirmArchive ? (
                <button type="button" className="ios-btn--plain" onClick={() => setConfirmArchive(true)} style={{ color: "var(--ios-label-2)", fontSize: 13 }}>
                  Tidy up: archive {staleOnes.length} exercises older than three weeks that were never practiced
                </button>
              ) : (
                <>
                  <span className="ios-footnote" style={{ color: "var(--ios-label-2)" }}>Archive {staleOnes.length}? They go, not get deleted — Undo is offered after.</span>
                  <button type="button" className="ios-btn ios-btn--primary" onClick={() => archive(staleOnes.map((e) => e.id), `${staleOnes.length} unpracticed exercises`)} style={{ fontSize: 14 }}>Yes, archive</button>
                  <button type="button" className="ios-btn--plain" onClick={() => setConfirmArchive(false)} style={{ color: "var(--ios-label-3)", fontSize: 14 }}>Keep them</button>
                </>
              )}
            </div>
          )}
          <p className="ios-group-footer ios-footnote">Four are picked each night across subjects. Tap one for the steps.</p>
        </>
      ),
    });
  }

  if (resourceSections.length > 0) {
    sections.push({
      id: "resources",
      area: "practice",
      title: "Practice websites",
      count: resourceSections.reduce((n, sec) => n + sec.items.length, 0) + STAPLES.length,
      summary: `Free sites for ${resourceSections.map((sec) => sec.label).join(", ")}, chosen for what ${kid} is working on now.`,
      search: [
        ...resourceSections.flatMap((sec) => sec.items.map((r) => hit(`rs-${r.url}`, r.name, r.note, `${sec.label} ${KIND_LABEL[r.kind]}`, r.url))),
        ...STAPLES.map((r) => hit(`st-${r.url}`, r.name, r.note, KIND_LABEL[r.kind], r.url)),
      ],
      body: (
        <>
          {resourceSections.map((sec) => (
            <div key={sec.label} className="ios-list" style={{ margin: "0 var(--ios-gutter) 10px" }}>
              <div className="ios-caption" style={{ padding: "10px 16px 2px", color: "var(--ios-label-3)",  fontWeight: 700 }}>For {sec.label}</div>
              {sec.items.map((r) => (
                <Cell key={r.url} href={r.url} title={r.name} subtitle={r.note} trailing={<span className="ios-caption" style={{ color: "var(--ios-label-3)", border: "1px solid currentColor", borderRadius: 999, padding: "2px 8px", whiteSpace: "nowrap" }}>{KIND_LABEL[r.kind]}</span>} />
              ))}
            </div>
          ))}
          <div className="ios-list" style={{ margin: "0 var(--ios-gutter)" }}>
            <div className="ios-caption" style={{ padding: "10px 16px 2px", color: "var(--ios-label-3)",  fontWeight: 700 }}>Always worth a visit</div>
            {STAPLES.map((r) => (
              <Cell key={r.url} href={r.url} title={r.name} subtitle={r.note} trailing={<span className="ios-caption" style={{ color: "var(--ios-label-3)", border: "1px solid currentColor", borderRadius: 999, padding: "2px 8px", whiteSpace: "nowrap" }}>{KIND_LABEL[r.kind]}</span>} />
            ))}
          </div>
        </>
      ),
    });
  }

  if (isGuardian) {
    const handSent = tasks.filter((t) => t.kind === "custom");
    const onScreen = handSent.filter((t) => !t.completedAt);
    sections.push({
      id: "send",
      area: "give",
      title: `Set pages for ${kid}`,
      count: onScreen.length || undefined,
      summary: onScreen.length
        ? `${onScreen.length} waiting on ${kid}'s screen: ${onScreen.map((t) => t.title).join(" · ")}`
        : `Type a job in your own words and it appears on ${kid}'s screen as a card he can tap, hear read aloud, and finish for a star.`,
      search: handSent.map((t) => hit(`hs-${t.id}`, t.title, t.completedAt ? "Done" : `On ${kid}'s screen`, "sent by hand job task")),
      body: (
        <>
          {/* Assign pages, the way a Kumon instructor sets the next packet: pick
              the skill and how many; he does them with the pencil; the marks
              come back on the job. */}
          <div className="ios-list" style={{ margin: "0 var(--ios-gutter) 12px", padding: "12px 16px 14px" }}>
            <div className="ios-subhead" style={{ fontWeight: 700, marginBottom: 4 }}>Pencil pages</div>
            <p className="ios-footnote" style={{ color: "var(--ios-label-2)", margin: "0 0 10px", lineHeight: 1.45 }}>
              {kid} writes the answers with the pencil. They mark themselves, and the score comes back here.
            </p>
            <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
              <Chip small selected={pagesKind === "math"} onClick={() => setPagesKind("math")}>Math</Chip>
              <Chip small selected={pagesKind === "spelling"} onClick={() => setPagesKind("spelling")}>This week&rsquo;s words</Chip>
            </div>
            {pagesKind === "math" ? (
              <div style={{ display: "grid", gap: 10 }}>
                <select value={pagesSkill} onChange={(e) => setPagesSkill(Number(e.target.value))} aria-label="Math skill"
                  style={{ width: "100%", padding: "12px 14px", borderRadius: 12, border: "1px solid var(--ios-separator)", background: "var(--ios-cell)", color: "var(--ios-label)", fontSize: 17 }}>
                  {MATH_SKILLS.map((k, i) => <option key={k.title} value={i + 1}>{i + 1}. {k.title}</option>)}
                </select>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span className="ios-footnote" style={{ color: "var(--ios-label-2)" }}>Problems</span>
                  {PAGE_COUNTS.map((n) => <Chip key={n} small selected={pagesCount === n} onClick={() => setPagesCount(n)}>{n}</Chip>)}
                </div>
              </div>
            ) : (
              <p className="ios-footnote" style={{ color: "var(--ios-label-2)", margin: 0 }}>
                {week ? `${week.words.length + week.sightWords.length} words: he hears each one and writes it.` : "No spelling words for this week yet."}
              </p>
            )}
            <button type="button" className="ios-btn ios-btn--primary" disabled={pending} onClick={sendPages} style={{ marginTop: 12, opacity: pending ? 0.5 : 1 }}>
              {pending ? "Assigning…" : `Assign to ${kid}`}
            </button>
          </div>

          {handSent.length > 0 && (
            <div className="ios-list" style={{ margin: "10px var(--ios-gutter) 0" }}>
              {onScreen.map((t) => (
                <Cell key={t.id} chevron={false} title={t.title} subtitle={`On ${kid}'s screen · sent ${fmtDate(t.assignedOn, false)}`}
                  trailing={<button type="button" className="ios-btn--plain" onClick={() => removeTask(t)} style={{ color: "var(--ios-label-3)" }}>Take back</button>} />
              ))}
              {handSent.filter((t) => t.completedAt).map((t) => (
                <Cell key={t.id} chevron={false} title={<span style={{ color: "var(--ios-label-2)", textDecoration: "line-through" }}>{t.title}</span>} subtitle={`${t.stars} star${t.stars === 1 ? "" : "s"}${t.childNote ? `. “${t.childNote}”` : ""}`}
                  trailing={<button type="button" className="ios-btn--plain" onClick={() => reopen(t)} style={{ color: "var(--ios-label-3)" }}>Undo</button>} />
              ))}
            </div>
          )}
        </>
      ),
    });
  }

  if (L && L.upcomingDates.length > 0) {
    sections.push({
      id: "dates",
      area: "school",
      title: "Coming up",
      count: L.upcomingDates.length,
      summary: `Next: ${L.upcomingDates[0].title}, ${soon(L.upcomingDates[0].date)}.`,
      search: L.upcomingDates.map((d, i) => hit(`dt-${i}`, d.title, `${fmtDate(d.date)}${DATE_KIND_LABEL[d.kind] ? ` · ${DATE_KIND_LABEL[d.kind]}` : ""}`, `${d.note ?? ""} ${d.kind}`)),
      body: (
        <div className="ios-list" style={{ margin: "0 var(--ios-gutter)" }}>
          {L.upcomingDates.map((d, i) => (
            <Cell key={i} chevron={false} lead={<IconBadge color={d.kind === "no_school" || d.kind === "early_dismissal" ? "var(--ios-orange)" : "var(--ios-tint)"}><Icons.CalendarIcon /></IconBadge>} title={d.title} subtitle={`${fmtDate(d.date)}${DATE_KIND_LABEL[d.kind] ? ` · ${DATE_KIND_LABEL[d.kind]}` : ""}${d.note ? ` · ${d.note}` : ""}`} trailing={<span className="ios-caption" style={{ color: daysUntil(d.date) <= 1 ? "var(--ios-orange)" : "var(--ios-label-3)" }}>{soon(d.date)}</span>} />
          ))}
        </div>
      ),
    });
  }

  if (L?.path) {
    const on = L.path.filter((p) => p.started);
    sections.push({
      id: "path",
      area: "practice",
      title: "Daily practice with Buddy",
      count: on.length ? `${on.reduce((n, p) => n + p.solid, 0)} solid` : undefined,
      summary: on.length ? on.map((p) => `${p.label}: ${p.current?.title ?? "finished"}`).join(". ") + "." : "Daily practice at their own pace, apart from school work. Not started yet.",
      search: L.path.flatMap((p) => p.skills.map((k) => hit(`pt-${k.id}`, k.title, `${p.label}, ${k.state === "solid" ? "solid" : k.state === "current" ? "working on it" : "still ahead"}`, `path skill grade ${k.grade}`))),
      body: <PathPanel childId={data.childId} first={kid} gradeLabel={L.gradeLabel} path={L.path} kidHref={kidHref} canEdit={isGuardian} />,
    });
  }

  if (L && L.assessments.length > 0) {
    sections.push({
      id: "progress",
      area: "school",
      title: "How it's going",
      count: `${trends.length} subject${trends.length === 1 ? "" : "s"}`,
      summary: watch ? `Weakest is ${watch.label} at ${watch.latest}%, across ${L.assessments.length} graded paper${L.assessments.length === 1 ? "" : "s"}.` : undefined,
      search: [
        ...trends.map((t) => hit(`tr-${t.subject}`, t.label, `${t.latestText} latest · ${t.latest}%`, `${t.subject} ${t.count} papers score grade`)),
        ...L.assessments.map((a) => hit(`as-${a.id}`, a.title, `${a.subject}${a.score != null && a.outOf ? ` · ${a.score}/${a.outOf}` : ""}`, `${a.teacherFeedback ?? ""} ${a.observations.join(" ")}`)),
      ],
      body: (
        <>
          <div className="ios-list" style={{ margin: "0 var(--ios-gutter)" }}>
            {trends.map((t) => {
              const a = arrow(t.delta);
              return (
                <Cell key={t.subject} chevron={false}
                  lead={<IconBadge color={SUBJECT_COLOR[t.subject] ?? SUBJECT_COLOR.other}><Icons.ChartIcon /></IconBadge>}
                  title={t.label}
                  subtitle={`${t.latestText} latest · ${t.count} paper${t.count === 1 ? "" : "s"}${t.lastOn ? ` · ${fmtDate(t.lastOn, false)}` : ""}`}
                  trailing={
                    <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {t.series.length > 1 ? <Sparkline points={t.series} color={pctColor(t.latest)} width={72} height={26} /> : <span style={{ width: 72 }} />}
                      <span style={{ fontWeight: 700, color: pctColor(t.latest), whiteSpace: "nowrap" }}>{t.latest}%</span>
                      {a.glyph && <span style={{ color: a.color, fontSize: 12 }}>{a.glyph}</span>}
                    </span>
                  }
                />
              );
            })}
          </div>
          <p className="ios-group-footer ios-footnote">One line per subject across every graded paper, weakest first. The arrow compares the latest paper with the one before it.</p>
        </>
      ),
    });
  }

  if (L && L.assessments.length > 0) {
    // A paper with no date on it takes the date it came home (its document's),
    // so September's undated test pages stop sitting at the top in November.
    const paperDay = (a: (typeof L.assessments)[number]) => a.assessedOn ?? sourceOf(a.documentId)?.docDate ?? sourceOf(a.documentId)?.createdAt.slice(0, 10) ?? "";
    const recentCut = addDays(thisMonday, -28);
    const allPapers = [...L.assessments].sort((a, b) => paperDay(b).localeCompare(paperDay(a)));
    const papers = allPapers.filter((a) => paperDay(a) >= recentCut).slice(0, 30);
    const olderPapers = allPapers.length - papers.length;
    sections.push({
      id: "papers",
      area: "school",
      title: "Graded papers",
      count: papers.length,
      accessory: olderPapers > 0 ? <div className="ios-caption" style={{ padding: "0 var(--ios-gutter) 6px", color: "var(--ios-label-3)" }}>Last four weeks. {olderPapers} older paper{olderPapers === 1 ? " is" : "s are"} kept with {olderPapers === 1 ? "its" : "their"} week: open Past weeks on This week.</div> : undefined,
      summary: papers.length === 0 ? "None came home in the last four weeks." : `${papers.length} paper${papers.length === 1 ? "" : "s"} in the last four weeks. Tap one for the teacher's note and what went wrong.`,
      search: papers.map((a) => hit(`pp-${a.id}`, a.title, `${SUBJECT_LABEL[a.subject] ?? a.subject}${a.score != null && a.outOf ? ` · ${a.score}/${a.outOf}` : ""}`, `${a.teacherFeedback ?? ""} ${a.observations.join(" ")} ${a.items.map((i) => i.prompt).join(" ")}`)),
      body: (
        <>
          <div className="ios-list" style={{ margin: "0 var(--ios-gutter)" }}>
            {(expanded.has("papers") ? papers : papers.slice(0, LIST_CAP)).map((a) => {
              const open = openPaper === a.id;
              const pctScore = a.score != null && a.outOf ? Math.round((a.score / a.outOf) * 100) : null;
              const wrong = a.items.filter((i) => i.correct === false);
              const doc = sourceOf(a.documentId);
              return (
                <div key={a.id}>
                  <Cell
                    chevron={false}
                    onClick={() => setOpenPaper(open ? null : a.id)}
                    lead={<IconBadge color={SUBJECT_COLOR[a.subject] ?? SUBJECT_COLOR.other}><Icons.ChartIcon /></IconBadge>}
                    title={a.title}
                    subtitle={`${SUBJECT_LABEL[a.subject] ?? a.subject}${a.assessedOn ? ` · ${fmtDate(a.assessedOn, false)}` : doc ? ` · scanned ${fmtDate(doc.createdAt.slice(0, 10), false)}` : ""}${wrong.length ? ` · ${wrong.length} to go over` : a.items.length ? " · all correct" : ""}`}
                    trailing={pctScore != null ? <span className="ios-num" style={{ fontWeight: 700, color: pctColor(pctScore), whiteSpace: "nowrap" }}>{a.score}/{a.outOf}</span> : undefined}
                  />
                  {open && (
                    <div style={{ padding: "4px 16px 14px", borderTop: "1px solid var(--ios-separator)" }}>
                      {a.teacherFeedback && (
                        <div style={{ margin: "8px 0" }}>
                          <div className="ios-caption" style={{ color: "var(--ios-label-3)",  fontWeight: 700, marginBottom: 2 }}>Teacher&rsquo;s note</div>
                          <div className="ios-subhead" style={{ whiteSpace: "pre-wrap", lineHeight: 1.5 }}>“{a.teacherFeedback}”</div>
                        </div>
                      )}
                      {a.observations.length > 0 && (
                        <div style={{ margin: "8px 0" }}>
                          <div className="ios-caption" style={{ color: "var(--ios-label-3)",  fontWeight: 700, marginBottom: 2 }}>What the paper shows</div>
                          <ul className="ios-subhead" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.5 }}>{a.observations.map((o, i) => <li key={i}>{o}</li>)}</ul>
                        </div>
                      )}
                      {a.items.length > 0 && (
                        <div style={{ margin: "8px 0" }}>
                          <div className="ios-caption" style={{ color: "var(--ios-label-3)",  fontWeight: 700, marginBottom: 4 }}>
                            {wrong.length ? `To go over · ${wrong.length} of ${a.items.length}` : `Every item · ${a.items.length}`}
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            {[...wrong, ...a.items.filter((i) => i.correct !== false)].map((it, i) => (
                              <div key={i} style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: 8, alignItems: "baseline", opacity: it.correct === false ? 1 : 0.6 }}>
                                <span aria-hidden style={{ color: it.correct === false ? "var(--ios-red)" : it.correct ? "var(--ios-green)" : "var(--ios-label-3)", fontWeight: 700 }}>{it.correct === false ? "✗" : it.correct ? "✓" : "·"}</span>
                                <span className="ios-subhead">
                                  {it.prompt}
                                  {it.correct === false && it.written ? <span style={{ color: "var(--ios-label-2)" }}> — wrote “{it.written}”</span> : null}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 8 }}>
                        {doc && <SourceChip doc={doc} onOpen={openDoc} />}
                        {doc && <span className="ios-caption" style={{ color: "var(--ios-label-3)" }}>Week of {fmtDate(docWeek(doc), false)}</span>}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {papers.length > LIST_CAP && !expanded.has("papers") && (
            <button type="button" className="ios-btn--plain" onClick={() => showAll("papers")} style={{ margin: "8px var(--ios-gutter) 0", color: "var(--ios-tint)", fontWeight: 600, fontSize: 14 }}>Show all {papers.length} papers</button>
          )}
          <p className="ios-group-footer ios-footnote">Each paper as the reader saw it. The red items are the ones to practice; Practice tonight was built from them.</p>
        </>
      ),
    });
  }

  if (nx && (nx.academics?.length ?? 0) > 0) {
    sections.push({
      id: "school",
      area: "school",
      title: "This week at school",
      count: nx.academics?.length ?? 0,
      accessory: <div style={{ padding: "0 var(--ios-gutter) 6px", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>{newsletter?.weekStart && <span className="ios-caption" style={{ color: "var(--ios-label-3)" }}>Week of {fmtDate(newsletter.weekStart, false)}</span>}<SourceChip doc={newsletter} onOpen={openDoc} /></div>,
      summary: `${(nx.academics ?? []).map((a) => a.subject).join(", ")}${newsletter?.docDate ? `, newsletter of ${fmtDate(newsletter.docDate, false)}` : ""}.`,
      search: (nx.academics ?? []).map((a, i) => hit(`ac-${i}`, a.subject, a.topics.join(" · "), "this week at school")),
      body: (
        <div className="ios-list" style={{ margin: "0 var(--ios-gutter)" }}>
          {(nx.academics ?? []).map((a, i) => <Cell key={i} chevron={false} title={a.subject} subtitle={a.topics.join(" · ")} />)}
        </div>
      ),
    });
  }

  if (isGuardian) {
    const ka = data.kidAccess;
    sections.push({
      id: "ipad",
      area: "setup",
      title: `${kid}'s iPad`,
      count: ka ? ka.devices.length : undefined,
      summary: !ka ? "Not set up yet."
        : !ka.hasPin && ka.devices.length === 0 ? `Give ${kid} a front door: a 4-digit number on their own iPad.`
        : `${ka.hasPin ? "Secret number set" : "No secret number yet"} · ${ka.devices.length === 0 ? "no iPad set up" : ka.devices.length === 1 ? "1 iPad" : `${ka.devices.length} iPads`}`,
      body: <KidIpadPanel childId={data.childId} first={kid} access={ka} />,
    });
  }

  if (isGuardian && L) {
    sections.push({
      id: "buddy",
      area: "setup",
      title: `What ${kid} asked Buddy`,
      count: L.tutorRecent.length,
      summary: L.tutorRecent.length === 0 ? "Nothing yet. Everything Buddy and the child say to each other is kept here for you." : `Latest: “${L.tutorRecent[0].content.replace(/\[\[([^\]]+)\]\]/g, "$1").slice(0, 70)}…”`,
      search: L.tutorRecent.map((m) => hit(`tu-${m.id}`, m.content.replace(/\[\[([^\]]+)\]\]/g, "$1"), m.role === "assistant" ? "Buddy" : kid, "tutor conversation", `/children/${data.childId}/buddy`)),
      body: (
        <div className="ios-list" style={{ margin: "0 var(--ios-gutter)" }}>
          {[...L.tutorRecent].reverse().slice(-6).map((m) => (
            <Cell key={m.id} chevron={false} lead={<span style={{ fontSize: 20, width: 30, textAlign: "center" }}>{m.role === "assistant" ? "\u{1F989}" : "\u{1F9D2}"}</span>} title={<span style={{ fontWeight: 400, color: m.role === "assistant" ? "var(--ios-label-2)" : "var(--ios-label)" }}>{m.content.replace(/\[\[([^\]]+)\]\]/g, "$1")}</span>} subtitle={new Date(m.createdAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })} />
          ))}
          <Cell href={`/children/${data.childId}/buddy`} lead={<IconBadge color="var(--ios-orange)"><Icons.SparkleIcon /></IconBadge>} title="All conversations" subtitle="By day and sitting" />
        </div>
      ),
    });
  }

  if (L && L.documents.length > 0) {
    sections.push({
      id: "docs",
      area: "school",
      title: "Papers and newsletters",
      count: L.documents.length,
      accessory: weekSource,
      summary: `${L.documents.length} scanned page${L.documents.length === 1 ? "" : "s"}, newest ${L.documents[0].docDate ? fmtDate(L.documents[0].docDate, false) : "recently"}.`,
      search: L.documents.map((d) => hit(`dc-${d.id}`, d.title, d.docDate ? fmtDate(d.docDate, false) : null, `${d.summary ?? ""} ${d.kind.replace("_", " ")}`)),
      body: (
        <>
          <div className="ios-list" style={{ margin: "0 var(--ios-gutter)" }}>
            {(expanded.has("docs") ? L.documents : L.documents.slice(0, LIST_CAP)).map((d) => (
              <Cell key={d.id} chevron={false}
                lead={<IconBadge color={d.kind === "newsletter" ? "var(--ios-tint)" : d.kind === "graded_work" ? "var(--ios-green)" : "#8E8E93"}><Icons.BookIcon /></IconBadge>}
                title={d.title}
                subtitle={`Week of ${fmtDate(docWeek(d), false)} · ${d.docDate ? fmtDate(d.docDate, false) : `added ${new Date(d.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`}${(d.extracted as { email?: { received_at?: string } }).email ? ` · by email ${new Date((d.extracted as { email: { received_at?: string } }).email.received_at ?? d.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : d.filePaths.length > 0 ? ` · ${d.filePaths.length} page${d.filePaths.length === 1 ? "" : "s"}` : " · no scan kept"}${d.summary ? ` · ${d.summary}` : ""}`}
                trailing={
                  <span style={{ display: "flex", gap: 12, alignItems: "center" }}>
                    {d.filePaths.length > 0 && <button type="button" className="ios-btn--plain" onClick={() => openDocument(d.id, d.title)} style={{ color: "var(--ios-tint)" }}>View</button>}
                    {isGuardian && <button type="button" className="ios-btn--plain" onClick={() => rebuildDocument(d.id, d.title, d.kind)} style={{ color: "var(--ios-label-2)" }}>Rebuild</button>}
                    {isGuardian && <button type="button" className="ios-btn--plain" onClick={() => removeDocument(d.id, d.title)} style={{ color: "var(--ios-red)" }}>Delete</button>}
                  </span>
                }
              />
            ))}
          </div>
          {L.documents.length > LIST_CAP && !expanded.has("docs") && (
            <button type="button" className="ios-btn--plain" onClick={() => showAll("docs")} style={{ margin: "8px var(--ios-gutter) 0", color: "var(--ios-tint)", fontWeight: 600, fontSize: 14 }}>Show all {L.documents.length} documents</button>
          )}
          <p className="ios-group-footer ios-footnote">Rebuild remakes the plan from the stored read — no camera, no waiting — with every recommended exercise back. Delete removes the document and everything it created.</p>
        </>
      ),
    });
  }

  sections.push({
    id: "routine",
    area: "care",
    title: "Routine and health",
    count: today.length + openNotes.length,
    summary: today.length === 0 && openNotes.length === 0 ? "Nothing on the list, no notes for the next visit." : `${today.length} on the routine, ${openNotes.length} note${openNotes.length === 1 ? "" : "s"} for the next visit.`,
    search: [
      ...activities.map((a) => hit(`ac-${a.id}`, a.title, a.completed ? "Done" : "On the routine", `${a.category} ${a.notes ?? ""}`)),
      ...healthNotes.map((h) => hit(`hn-${h.id}`, h.note, h.resolved ? "Resolved" : "For the next visit", "health note doctor visit")),
    ],
    body: (
      <>
        <div className="ios-list" style={{ margin: "0 var(--ios-gutter)" }}>
          {today.map((a) => {
            const meta = CATEGORY_META[a.category] ?? CATEGORY_META.other;
            return (
              <Cell key={a.id} onClick={() => complete(a.id)} chevron={false} lead={<IconBadge color={meta.color}>{meta.icon}</IconBadge>} title={a.title}
                trailing={<span aria-hidden style={{ width: 26, height: 26, borderRadius: "50%", border: "2px solid var(--ios-separator)", flexShrink: 0 }} />} />
            );
          })}
          {done.map((a) => (
            <Cell key={a.id} chevron={false} lead={<IconBadge color="var(--ios-green)"><Icons.ChecklistIcon /></IconBadge>} title={<span style={{ textDecoration: "line-through", color: "var(--ios-label-2)" }}>{a.title}</span>} />
          ))}
          {openNotes.map((h) => (
            <Cell key={h.id} chevron={false} lead={<IconBadge color="#B565A7"><Icons.HeartIcon /></IconBadge>} title={h.note} subtitle={h.targetVisitDate ? `For the visit on ${fmtDate(h.targetVisitDate, false)}` : "For the next visit"}
              trailing={<button type="button" className="ios-btn--plain" onClick={() => resolveNote(h.id)} style={{ fontSize: 15 }}>Resolve</button>} />
          ))}
        </div>
        <div style={{ margin: "12px var(--ios-gutter) 0" }}>
          <AddActivityForm childId={data.childId} viewerUserId={viewerUserId} onAdded={(a) => setActivities((prev) => [...prev, a])} />
        </div>
        <div style={{ margin: "12px var(--ios-gutter) 0" }}>
          <AddHealthNoteForm childId={data.childId} viewerUserId={viewerUserId} onAdded={(h) => setHealthNotes((prev) => [...prev, h])} />
        </div>
      </>
    ),
  });

  if (pastWeeks.length > 0) {
    sections.push({
      id: "past",
      area: "school",
      title: "Past weeks",
      count: pastWeeks.length,
      summary: "The words, verses and papers from an earlier week.",
      body: lookback ? (
        <WeekLookback
          {...lookback}
          childId={data.childId}
          docById={docById}
          onOpen={openDoc}
          onOlder={pastWeeks.indexOf(weekView) < pastWeeks.length - 1 ? () => setWeekView(pastWeeks[pastWeeks.indexOf(weekView) + 1]) : null}
          onNewer={pastWeeks.indexOf(weekView) > 0 ? () => setWeekView(pastWeeks[pastWeeks.indexOf(weekView) - 1]) : null}
          onCurrent={() => setWeekView("current")}
        />
      ) : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "0 var(--ios-gutter)" }}>
          {pastWeeks.map((w) => <Chip key={w} onClick={() => setWeekView(w)}>{fmtDate(w, false)}</Chip>)}
        </div>
      ),
    });
  }

  // ── The pages ───────────────────────────────────────────────────────────
  const inArea = (a: Area) => PAGE_ORDER[a]?.map((id) => sections.find((x) => x.id === id)).filter((x): x is Section => !!x) ?? sections.filter((x) => x.area === a);
  const nextDate = L?.upcomingDates[0];
  const areas: { id: Area; title: string; now: string }[] = [
    { id: "practice", title: "Practice", now: "Spelling, verses and exercises" },
    { id: "school", title: "School", now: nextDate ? `${nextDate.title}, ${soon(nextDate.date)}` : "Grades, papers and past weeks" },
    { id: "care", title: "Routine and health", now: today.length + openNotes.length === 0 ? "Nothing on the list" : [today.length ? `${today.length} to do` : null, openNotes.length ? `${openNotes.length} for the next visit` : null].filter(Boolean).join(", ") },
    ...(isGuardian ? [{ id: "setup" as const, title: "Setup", now: `${kid}’s iPad and chats with Buddy` }] : []),
  ];
  const page = see === "give" && isGuardian ? { id: "give" as const, title: `Set pages for ${kid}` } : areas.find((a) => a.id === see && inArea(a.id).length > 0) ?? null;
  const onPage = page ? inArea(page.id) : [];
  // One section open at a time: the one that was asked for, or the first.
  const shownSec = page && openSec?.page === page.id ? openSec.id : onPage.find((x) => x.id === at)?.id ?? onPage[0]?.id ?? null;

  function goTo(area: Area, section?: string) {
    if (!see) weekScroll.current = document.querySelector(".ios-scroll")?.scrollTop ?? 0;
    setOpenSec(null); setWeekView("current"); setOpenExercise(null); setOpenPaper(null);
    setQuery(""); setLiveQuery(""); setFinding(false);
    window.history.pushState(null, "", `/children/${data.childId}?see=${area}${section ? `&at=${section}` : ""}`);
  }
  /** Open the page a section lives on, with that section open. */
  function reveal(id: string) {
    const sec = sections.find((x) => x.id === id);
    if (!sec || sec.area === "week") { setQuery(""); setLiveQuery(""); setFinding(false); return; }
    goTo(sec.area, id);
  }

  // ── Find ────────────────────────────────────────────────────────────────
  const terms = query.trim().length >= 2 ? query.trim().toLowerCase().split(/\s+/).filter(Boolean) : [];
  const results = terms.length === 0 ? [] : sections
    .map((sec) => ({ sec, hits: (sec.search ?? []).filter((h) => matches(h.text, terms)) }))
    .filter((r) => r.hits.length > 0);

  function togglePin() {
    const next = !pinned;
    setPinned(next);
    start(async () => {
      const r = await setPinnedChild(data.childId, next);
      if (r.error) { setPinned(!next); say(`Couldn't change that: ${r.error}`); return; }
      say(next ? `${kid}'s week is on your Today screen.` : `Removed ${kid} from your Today screen.`);
    });
  }

  return (
    <>
      <LargeTitle title={page ? page.title : data.name} subtitle={page ? kid : [L?.gradeLabel, data.age != null ? `age ${data.age}` : null].filter(Boolean).join(", ") || undefined} />

      {notice && (
        <div role="status" className="ios-list" style={{ position: "sticky", top: 8, zIndex: 5, margin: "0 var(--ios-gutter) 8px", padding: "4px 14px", minHeight: 52, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, boxShadow: "0 6px 20px rgba(0,0,0,.14)" }}>
          <span className="ios-subhead">{notice.text}</span>
          {notice.undo && <button type="button" className="text-btn" onClick={() => { notice.undo?.(); setNotice(null); }}>Undo</button>}
        </div>
      )}

      {page ? (
        <div style={{ paddingBottom: 28 }}>
          {page.id === "setup" && (
            <div className="plain-card" style={{ margin: "14px var(--ios-gutter) 10px" }}>
              <label className="line"><span className="line-main"><b>Show {kid}&rsquo;s week on my Today screen</b><small>Only changes yours</small></span><input type="checkbox" checked={pinned} onChange={togglePin} /></label>
              <div className="line"><span className="line-main"><b>Start a new week</b><small>Puts older practice and unfinished jobs away. You can undo it.</small></span><button type="button" className="text-btn" onClick={newWeek}>Start</button></div>
            </div>
          )}
          {onPage.length === 1 && page.id !== "setup" ? <div style={{ paddingTop: 14 }}>{onPage[0].body}</div> : onPage.map((sec) => (
            <Fold
              key={sec.id}
              id={sec.id}
              storageKey={`ch-fold-${sec.id}-${data.childId}`}
              title={sec.title}
              count={sec.count}
              summary={sec.summary}
              accessory={sec.id === shownSec ? sec.accessory : undefined}
              open={sec.id === shownSec}
              onToggle={() => setOpenSec({ page: page.id, id: sec.id === shownSec ? null : sec.id })}
            >
              {sec.body}
            </Fold>
          ))}
        </div>
      ) : (
        <div className="page-pad stack stack--lg">
          {justSaved && !notice && (
            <div role="status" className="plain-card" style={{ padding: "12px 16px" }}>
              <b>Saved</b>
              <p className="muted" style={{ marginTop: 2 }}>
                {Number(params.get("reminders") ?? 0) > 0 ? `${params.get("reminders")} reminders and ` : ""}{Number(params.get("todos") ?? 0) > 0 ? `${params.get("todos")} practice to-dos ` : ""}{(Number(params.get("reminders") ?? 0) + Number(params.get("todos") ?? 0)) > 0 ? "are on Today for both of you." : "Nothing was added to Today."}
                {params.get("pages") === "0" ? " The page photos could not be attached; the plan was kept without them." : ""}
                {Number(params.get("archived") ?? 0) > 0 ? ` ${params.get("archived")} items from last week were put away.` : ""}
                {" "}If it was read wrong, delete it under School, Papers and newsletters.
              </p>
            </div>
          )}

          {isGuardian && (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <Link className="btn2 btn2--primary" href={kidHref} style={{ flex: "1 1 130px" }}>{kid}&rsquo;s screen</Link>
              <Link className="btn2" href={`/children/${data.childId}/import`} style={{ flex: "1 1 130px" }}>Add papers</Link>
            </div>
          )}

          <div className="cols">
            <div className="col">
              <section className="stack">
                <h2 className="sec-title">{sourceStale && sourceWeek ? `Week of ${fmtDate(sourceWeek, false)}` : "This week"}</h2>
                {sourceStale && <p className="muted">This is from the newest newsletter we have.{isGuardian && <> <Link href={`/children/${data.childId}/import`} style={{ color: "var(--ios-tint)", fontWeight: 600 }}>Add this week&rsquo;s</Link></>}</p>}
                <WeekProgress items={weekItems} note={week?.testOn && daysUntil(week.testOn) >= 0 ? `Spelling test ${soon(week.testOn).replace("Today", "today").replace("Tomorrow", "tomorrow")}` : null} />
                <WeekList items={weekItems} onOpen={reveal} emptyNote="Nothing yet. Add a photo of the newsletter or a graded paper and this list fills itself in." />
              </section>
            </div>

            <div className="col">
              {isGuardian && (
                <section className="stack" style={{ gap: 10 }}>
                  <h2 className="sec-title">Give {kid} a job</h2>
                  <form className="inline-form" onSubmit={(e) => { e.preventDefault(); sendCustom(); }}>
                    <input className="field" value={customTask} onChange={(e) => setCustomTask(e.target.value)} placeholder="Read one page to Mom" aria-label={`A job for ${kid}`} enterKeyHint="send" />
                    <button type="submit" className="btn2" disabled={!customTask.trim() || pending}>Send</button>
                  </form>
                  <button type="button" className="text-btn text-btn--start" onClick={() => goTo("give")}>Set math or spelling pages</button>
                </section>
              )}

              {((L?.path?.length ?? 0) > 0 || watch) && (
                <section className="stack" style={{ gap: 10 }}>
                  <h2 className="sec-title">How {kid} is doing</h2>
                  <div className="plain-card">
                    {L?.path?.map((p) => (
                      <button key={p.subject} type="button" className="line" onClick={() => reveal("path")}>
                        <span className="line-main"><b>{p.label}</b><small>{p.started ? p.current?.title ?? "Every skill finished" : "Not started"}</small></span>
                        {p.started && <span className="line-num" style={{ fontWeight: 500, color: "var(--ios-label-2)" }}>{p.solid} of {p.total}</span>}
                      </button>
                    ))}
                    {watch && (
                      <button type="button" className="line" onClick={() => reveal("progress")}>
                        <span className="line-main"><b>Schoolwork</b><small>{watch.latest >= 90 ? "Strong in every subject" : `${watch.label} needs the most help`}</small></span>
                        <span className="line-num" style={{ color: pctColor(watch.latest) }}>{watch.latest}%</span>
                      </button>
                    )}
                  </div>
                </section>
              )}

              <section className="stack" style={{ gap: 10 }}>
                <div className="row-between">
                  <h2 className="sec-title">More</h2>
                  <button type="button" className="text-btn" aria-expanded={finding} onClick={() => { setQuery(""); setLiveQuery(""); setFinding((v) => !v); }}>{finding ? "Close" : "Find"}</button>
                </div>
                {finding && <input autoFocus className="field" type="search" enterKeyHint="search" value={liveQuery} onChange={(e) => setLiveQuery(e.target.value)} placeholder="A word, a date, a paper" aria-label={`Find anything about ${kid}`} />}
                {terms.length > 0 ? (
                  results.length === 0 ? <p className="muted" role="status">Nothing matches “{query.trim()}”.</p> : (
                    <div className="plain-card">
                      {results.flatMap(({ sec, hits }) => hits.slice(0, 8).map((h) => h.href
                        ? <Link key={`${sec.id}-${h.key}`} className="line" href={h.href}><span className="line-main"><b>{h.title}</b><small>{[sec.title, h.sub].filter(Boolean).join(", ")}</small></span></Link>
                        : <button key={`${sec.id}-${h.key}`} type="button" className="line" onClick={() => reveal(sec.id)}><span className="line-main"><b>{h.title}</b><small>{[sec.title, h.sub].filter(Boolean).join(", ")}</small></span></button>))}
                    </div>
                  )
                ) : (
                  <div className="plain-card">
                    {areas.map((a) => (
                      <button key={a.id} type="button" className="line" onClick={() => goTo(a.id)}>
                        <span className="line-main"><b>{a.title}</b><small>{a.now}</small></span>
                        <span aria-hidden style={{ color: "var(--ios-label-3)", display: "inline-flex" }}><Icons.ChevronRight /></span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      )}

      {viewer && <DocumentViewer title={viewer.title} urls={viewer.urls} initialPage={viewer.page ?? 0} onClose={() => setViewer(null)} />}
      {pending && <span className="ios-caption" style={{ position: "fixed", bottom: 90, right: 16, color: "var(--ios-label-3)" }}>Saving…</span>}
    </>
  );
}
