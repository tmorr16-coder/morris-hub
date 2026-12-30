import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

async function load(path, deps = {}) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
  const exports = {};
  new Function("require", "exports", outputText)((id) => { if (!(id in deps)) throw Error(id); return deps[id]; }, exports);
  return exports;
}
const scripture = await load("../lib/scripture.ts", { "./bible-verses": await load("../lib/bible-verses.ts") });
const brief = await load("../lib/day-brief.ts");
const cal = await load("../lib/calendar-items.ts", { "./day-brief": brief, "./google-add": await load("../lib/google-add.ts") });
const V = await load("../lib/voice-items.ts", { "./calendar-items": cal, "./scripture": scripture });
const item = (o) => V.cleanItem({ title: "Thing", ...o });
const TODAY = "2026-12-30";

test("an item keeps only legal values", () => {
  const i = item({ kind: "nonsense", date: "2026-02-31", time: "25:00", repeat: "hourly", category: "x", meal: 4, high: "yes", user_id: "someone" });
  assert.deepEqual([i.kind, i.date, i.time, i.repeat, i.category, i.meal, i.high], ["todo", "", "", "once", "general", "snack", false]);
  assert.equal("user_id" in i, false);
  assert.equal(V.cleanItem({ kind: "todo", title: "  " }), null);
  assert.equal(V.cleanItem("x"), null);
});

test("what was left unsaid is filled in, not invented", () => {
  const d = (o, now = "10:20") => { const i = V.withDefaults(item(o), TODAY, now); return [i.kind, i.date, i.time]; };
  assert.deepEqual(d({ kind: "reminder" }), ["todo", "", ""], "no day named: a to-do");
  assert.deepEqual(d({ kind: "reminder", time: "15:00" }), ["reminder", TODAY, "15:00"]);
  assert.deepEqual(d({ kind: "reminder", time: "08:00" }), ["reminder", "2026-12-31", "08:00"], "already past: tomorrow");
  assert.deepEqual(d({ kind: "reminder", date: TODAY }), ["reminder", TODAY, "11:00"], "today, no time: the next hour");
  assert.deepEqual(d({ kind: "work", date: TODAY }, "23:30"), ["work", TODAY, "23:59"]);
  assert.deepEqual(d({ kind: "event", date: "2027-01-05" }), ["event", "2027-01-05", ""], "all day");
  assert.deepEqual(d({ kind: "workout", date: "2027-01-05" }), ["workout", "2027-01-05", "09:00"]);
  assert.deepEqual(d({ kind: "meal" }), ["meal", TODAY, ""]);
});

test("an item says what it still needs", () => {
  assert.equal(V.problem(item({ kind: "reminder", date: TODAY })), "");
  assert.match(V.problem(item({ kind: "event" })), /day/);
  assert.match(V.problem(item({ kind: "step" })), /goal/);
  assert.match(V.problem(item({ kind: "bible", text: "Hope", passage: "Nowhere 3" })), /passage/);
  assert.match(V.problem(item({ kind: "journal" })), /words/);
});

test("a reflection lands on its passage, or in the journal without one", () => {
  const i = item({ kind: "bible", title: "Hope", text: "God works all things for good.", passage: "rom 8 28" });
  assert.deepEqual(V.noteRow(i, (b) => scripture.BOOKS[b].id), { book_id: "ROM", chapter_num: 8, verse_start: 28, verse_end: 28, reference: "Romans 8:28", content: "Hope\n\nGod works all things for good." });
  const chapter = V.noteRow({ ...i, passage: "Psalm 23" }, (b) => scripture.BOOKS[b].id);
  assert.deepEqual([chapter.reference, chapter.verse_start, chapter.verse_end], ["Psalm 23", null, null]);
  assert.equal(V.placeOf(i).href, "/bible/notes");
  assert.equal(V.placeOf({ ...i, passage: "" }).href, "/home/journal");
});

test("a spoken workout becomes a plan the tracker opens", () => {
  const p = V.planLines("- Back Squat 4x5\nBench Press, 3 sets of 10 reps\nRunning 30 min 3 mi\nPlank\n\nCycling 20 minutes");
  assert.deepEqual(p.exercises, [{ name: "Back Squat", sets: 4, reps: 5 }, { name: "Bench Press", sets: 3, reps: 10 }, { name: "Plank", sets: 3, reps: 10 }]);
  assert.deepEqual(p.cardio, [{ type: "Running", durationMin: 30, distanceMiles: 3 }, { type: "Cycling", durationMin: 20 }]);
  const json = V.planJson({ ...p, exercises: [{ name: "Développé", sets: 3, reps: 8 }] }, () => ["chest"]);
  const back = JSON.parse(atob(Buffer.from(json).toString("base64")));
  assert.equal(back.exercises[0].name, "Développé");
  assert.deepEqual([back.exercises[0].primary, back.cardio.type, back.blocks.length], [["chest"], "Running", 1]);
});

test("speech to text: formats, and a second model when the first fails", async () => {
  const T = await load("../lib/transcribe.ts");
  assert.equal(T.audioFormat("audio/webm;codecs=opus"), "webm");
  assert.equal(T.audioFormat("audio/mp4"), "m4a");
  assert.equal(T.audioFormat("text/html"), null);
  const real = globalThis.fetch, asked = [];
  try {
    globalThis.fetch = async (_u, o) => { const b = JSON.parse(o.body); asked.push(b.model); assert.equal(b.input_audio.data, "aGk="); return asked.length === 1 ? new Response("busy", { status: 503 }) : Response.json({ text: " Buy milk. " }); };
    assert.equal(await T.transcribe(Buffer.from("hi"), "webm"), "Buy milk.");
    assert.equal(new Set(asked).size, 2);
    globalThis.fetch = async () => new Response("no", { status: 500 });
    await assert.rejects(T.transcribe(Buffer.from("hi"), "webm"), /500/);
  } finally { globalThis.fetch = real; }
});

async function actions(user = { id: "me", user_metadata: { timezone: "America/New_York" } }) {
  const log = [];
  const table = (schema) => (name) => {
    const q = { insert: (row) => { log.push([`${schema}.${name}`, row]); return Promise.resolve({ error: null }); }, select: () => q, eq: (c, v) => { (q.f ??= {})[c] = v; return q; }, maybeSingle: async () => ({ data: q.f.id === "goal1" && q.f.user_id === "me" ? { id: "goal1" } : null }) };
    return q;
  };
  const call = (name, out = {}) => async (d) => { log.push([name, d]); return out; };
  const A = await load("../app/home/voice-actions.ts", {
    "next/cache": { revalidatePath() {} },
    "@/lib/supabase/server": { getCurrentUser: async () => user, createServiceClient: () => ({ schema: (s) => ({ from: table(s) }) }) },
    "@/lib/module-access": { hasModuleAccess: async () => true },
    "@/lib/timezone": { getUserTimezone: (m) => m.timezone },
    "@/lib/calendar-items": cal, "@/lib/scripture": scripture, "@/lib/voice-items": V,
    "@/app/health/workout/actions": { scheduleWorkout: call("scheduleWorkout") },
    "@/app/health/workout/_lib/build-plan": { groupsForExercise: () => ["quads"] },
    "@/app/health/nutrition/actions": { addMeal: call("addMeal") },
    "./family/calendar/actions": { saveItem: call("saveItem", { error: "table missing" }) },
    "./actions": { addTodo: call("addTodo"), addReminder: call("addReminder") },
  });
  return { A, log };
}

test("each kind is saved where its own screen reads it, and one failure doesn't stop the rest", async () => {
  const { A, log } = await actions();
  const said = [
    { kind: "todo", title: "Call Sam", high: true }, { kind: "work", title: "Send the report", date: "2027-01-04", time: "09:00" },
    { kind: "event", title: "Dentist", date: "2027-01-05", time: "15:00" }, { kind: "workout", title: "Legs", date: "2027-01-05", text: "Back Squat 4x5" },
    { kind: "workout", title: "Gym", date: "2027-01-06" }, { kind: "bible", text: "Hope", passage: "Romans 8:28" }, { kind: "bible", text: "Grateful" },
    { kind: "shopping", title: "Milk" }, { kind: "meal", title: "Eggs", date: TODAY, meal: "breakfast" }, { kind: "step", title: "Update resume", goalId: "goal1" }, { kind: "step", title: "x", goalId: "theirs" },
    { kind: "event", title: "No day" },
  ];
  const res = await A.fileItems(said);
  assert.deepEqual(res.map((r) => r.ok), [true, true, false, true, true, true, true, true, true, true, false, false]);
  assert.equal(res[1].href, "/career");
  assert.match(res[11].error, /day/);
  const row = (n, k = 0) => log.filter(([x]) => x === n)[k][1];
  assert.equal(row("addTodo").priority, "high");
  assert.deepEqual([row("addReminder").category, row("addReminder").source_app, row("addReminder").due_at], ["work", "career", "2027-01-04T14:00:00.000Z"]);
  assert.equal(JSON.parse(atob(row("scheduleWorkout").planEncoded)).exercises[0].name, "Back Squat");
  assert.equal(row("scheduleWorkout", 1).planEncoded, null);
  assert.deepEqual([row("bible.notes").user_id, row("bible.notes").reference], ["me", "Romans 8:28"]);
  assert.equal(row("hub.journal_entries").title, "Bible reflection");
  assert.equal(row("hub.shopping_items").circle_owner_id, "me");
  assert.equal(log.filter(([n]) => n === "career.career_milestones").length, 1, "never someone else's goal");
});

test("nobody signed out can save", async () => {
  const { A, log } = await actions(null);
  assert.equal((await A.fileItems([{ kind: "todo", title: "x" }]))[0].ok, false);
  assert.equal(log.length, 0);
});
