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
const dir = "../app/children/_lib/";
const W = await load(`${dir}workbook.ts`);
const math = await load(`${dir}path/math.ts`, { "../workbook": W });
const reading = await load(`${dir}path/reading.ts`, { "../workbook": W, "./math": math });
const P = await load(`${dir}path/mastery.ts`, { "../workbook": W, "./math": math, "./reading": reading });
const each = (list, n, fn) => list.forEach((k, i) => { for (let s = 0; s < n; s++) { const r = W.rng(s * 7919 + i * 104729 + 1); fn(k, k.make(r), s); } });

/** Works the sum out from what is printed on the page, without the skill's own answer. */
function solve(display) {
  const js = (t) => t.replace(/\u00D7/g, "*").replace(/\u00F7/g, "/").replace(/\u2212/g, "-");
  if (/^[\d\s+*/\-=\u00D7\u00F7\u2212\u25A1]+$/.test(display) && display.includes("=")) {
    const [l, r] = js(display).split("=").map((x) => x.trim());
    if (!display.includes("\u25A1")) return Function(`return ${l}`)();
    for (let v = 0; v <= 2000; v++) { const f = (x) => Function(`return ${x.replace("\u25A1", v)}`)(); if (Math.abs(f(l) - f(r)) < 1e-9) return v; }
  }
  return null;
}

test("every math problem is answered correctly", () => {
  let checked = 0;
  each(math.MATH_PATH, 400, (k, p) => {
    const where = `${k.id}: ${p.display}`;
    assert.ok(p.answer !== "" && !/NaN|undefined|Infinity/.test(JSON.stringify(p)), where);
    if (p.kind === "number") { assert.match(p.answer, /^\d{1,5}$/, where); const v = solve(p.display); if (v !== null) { checked++; assert.equal(Number(p.answer), v, where); } }
    assert.ok(p.steps.at(-1).includes(p.answer), `${where} — the last step gives the answer`);
    assert.ok(p.steps.length >= 2, where);
  });
  assert.ok(checked > 8000);
});

test("problems in words, coins, clocks and fractions add up too", () => {
  const n = (s) => s.match(/\d+/g).map(Number);
  const by = Object.fromEntries(math.MATH_PATH.map((k) => [k.id, k]));
  const run = (id, fn) => { for (let s = 1; s < 500; s++) { const p = by[id].make(W.rng(s * 31337)); assert.equal(p.answer, String(fn(p)), `${id}: ${p.display} ${p.say}`); } };
  run("m17", (p) => { const [a, b, c] = n(p.display); return c + (b - a); });
  run("m20", (p) => { const [h, t, o] = n(p.display); return h * 100 + t * 10 + o; });
  run("m21", (p) => Math.max(...n(p.say)));
  run("m24", (p) => [...p.display.matchAll(/(\d+) (quarter|dime|nickel|penn)/g)].reduce((t, [, k, w]) => t + k * { quarter: 25, dime: 10, nickel: 5, penn: 1 }[w], 0));
  run("m25", (p) => `${p.clock.h}:${String(p.clock.m).padStart(2, "0")}`);
  run("m26", (p) => { const [a, b] = n(p.display); return a * b; });
  run("m32", (p) => `${p.bar.shaded}/${p.bar.parts}`);
  run("m34", (p) => { const [a, b] = n(p.display); return a * b; });
  run("m35", (p) => { const [a, u] = n(p.display); return Math.round(a / u) * u; });
  run("m36", (p) => { const [g, e, c] = n(p.display); return p.display.includes("finds") ? g * e + c : g * e - c; });
  run("m38", (p) => { const [a, b] = n(p.display); return a % b; });
  run("m40", (p) => { const [a, d, b] = n(p.display); return `${a + b}/${d}`; });
  const value = (t) => (t.includes("/") ? n(t)[0] / n(t)[1] : Number(t));
  for (const id of ["m33", "m42"]) run(id, (p) => [...p.choices].sort((a, b) => value(b) - value(a))[0]);
});

test("every choice has the answer once, and no answer is given away", () => {
  each([...math.MATH_PATH, ...reading.READING_PATH], 300, (k, p) => {
    const where = `${k.id}: ${p.display}`;
    if (p.kind !== "choice") return;
    assert.ok(p.choices.length >= 2 && p.choices.length <= 4, where);
    assert.equal(new Set(p.choices).size, p.choices.length, where);
    assert.equal(p.choices.filter((c) => c === p.answer).length, 1, where);
    if (p.written) { assert.ok(!p.written.includes(p.answer) && !p.display.split(" ").includes(p.answer), where); assert.ok(!p.steps.slice(0, -1).some((s) => new RegExp(`\\b${p.answer}\\b`).test(s)), `${where} ${p.answer}`); }
  });
  for (const k of reading.READING_PATH) {
    const seen = new Set(); for (let s = 0; s < 400; s++) { const p = k.make(W.rng(s * 6151 + 3)); seen.add(`${p.passage}${p.display}${p.say}`); }
    assert.ok(seen.size >= P.NEW_PER_SET + 1, `${k.id} has ${seen.size} different problems`);
  }
});

test("skills run from first grade up and have their own ids", () => {
  for (const path of Object.values(P.PATHS)) {
    assert.equal(path[0].grade, 1); assert.equal(path.at(-1).grade, 4);
    assert.equal(new Set(path.map((k) => k.id)).size, path.length);
    path.forEach((k, i) => i && assert.ok(k.grade >= path[i - 1].grade, k.id));
  }
});

const merge = (states, changed) => [...states.filter((s) => !changed.some((c) => c.skill === s.skill)), ...changed];
const sit = (subject, states, today, right, seed = 5) => { const set = P.planSet(subject, states, today, seed); const seen = {}; const out = P.applySet(subject, states, set.items.map((i) => ({ skill: i.skill, firstTry: right(i, seen[i.skill] = (seen[i.skill] ?? 0) + 1) })), today); return { set, out, states: merge(states, out.changed) }; };
const D0 = "2026-12-25", D = (n) => P.addDays(D0, n);
const get = (states, id) => states.find((s) => s.skill === id);

test("a skill needs strong work on two different days", () => {
  const six = (_i, n) => n !== 1;                       // one miss in seven
  let r = sit("math", [], D0, six);
  assert.equal(r.set.showExample, true); assert.equal(r.set.items.length, 7);
  assert.equal(r.out.mastered, null); assert.equal(get(r.states, "m1").strongDays, 1);
  r = sit("math", r.states, D0, six);                   // again the same evening
  assert.equal(r.out.mastered, null); assert.equal(get(r.states, "m1").strongDays, 1);
  assert.equal(r.set.showExample, false);
  r = sit("math", r.states, D(1), six);
  assert.equal(r.out.mastered.id, "m1"); assert.equal(r.out.next.id, "m2");
  assert.equal(get(r.states, "m1").dueOn, D(3));
});

test("a perfect first go moves straight on, and is still checked again", () => {
  const r = sit("reading", [], D0, () => true);
  assert.equal(r.out.mastered.id, "r1"); assert.equal(get(r.states, "r1").dueOn, D(2));
});

test("a hard set starts the count over, shows the example and adds the skill underneath", () => {
  let s = sit("math", [], D0, () => true).states;       // m1 solid
  s = sit("math", s, D(1), (_i, n) => n !== 1).states;  // one strong day on m2
  let r = sit("math", s, D(1), () => false);
  assert.equal(get(r.states, "m2").strongDays, 0); assert.equal(get(r.states, "m2").slips, 1);
  r = sit("math", r.states, D(1), () => false);
  assert.equal(r.set.showExample, true); assert.ok(r.set.items.some((i) => i.skill === "m1"));
  assert.equal(get(r.states, "m2").slips, 2);
  assert.equal(get(r.states, "m1").status, "solid");    // not due, so it is only a warm-up
});

test("solid skills come back further and further apart, and two misses mean learning it again", () => {
  let s = P.placeAt("math", [], 1, D0, "check"); let day = get(s, "m1").dueOn; const gaps = [];
  for (let i = 0; i < 5; i++) { s = sit("math", s, day, (k) => k.skill === "m1").states; const next = get(s, "m1").dueOn; gaps.push((Date.parse(next) - Date.parse(day)) / 864e5); day = next; }
  assert.deepEqual(gaps, [5, 12, 30, 60, 120]);
  let r = sit("math", s, day, () => false); assert.equal(get(r.states, "m1").dueOn, P.addDays(day, 1));
  r = sit("math", r.states, P.addDays(day, 1), () => false);
  assert.equal(get(r.states, "m1").status, "learning"); assert.equal(P.currentSkill("math", r.states).id, "m1");
});

test("the starting check lands where the child is", () => {
  for (const subject of ["math", "reading"]) {
    const size = P.PATHS[subject].length;
    for (let knows = 0; knows <= size; knows++) {
      const answers = []; let step;
      while ("ask" in (step = P.checkNext(subject, answers))) { assert.ok(answers.length < 40); answers.push({ index: step.ask, right: step.ask < knows }); }
      assert.ok(answers.length <= P.CHECK_LIMIT + 2, `${subject} ${knows}: ${answers.length}`);
      assert.ok(step.start <= knows, `${subject}: knows ${knows}, placed at ${step.start}`);
      if (knows <= 24) assert.equal(step.start, knows);
    }
    // One slip does not decide it.
    let slipped = false; const answers = []; let step;
    while ("ask" in (step = P.checkNext(subject, answers))) { const slip = step.ask === 3 && !slipped; if (slip) slipped = true; answers.push({ index: step.ask, right: step.ask < 9 && !slip }); }
    assert.equal(step.start, 9);
  }
});

test("moving a child keeps earned skills and spreads the checks out", () => {
  const s = P.placeAt("math", [], 10, D0, "check");
  assert.equal(P.currentSkill("math", s).id, "m11"); assert.equal(s.length, 10);
  const perDay = {}; for (const x of s) { assert.ok(x.dueOn > D0); perDay[x.dueOn] = (perDay[x.dueOn] ?? 0) + 1; }
  assert.ok(Math.max(...Object.values(perDay)) <= 2);
  assert.equal(P.currentSkill("math", P.placeAt("math", s, 4, D0, "parent")).id, "m5");
  assert.equal(P.currentSkill("math", P.placeAt("math", s, 0, D0, "parent")).id, "m1");
});

test("a finished path still gives practice", () => {
  const s = P.placeAt("reading", [], 26, D0, "check"); const set = P.planSet("reading", s, D0, 9);
  assert.equal(set.skill, null); assert.equal(set.items.length, 10);
});

test("a worked example is never a problem from the page", () => {
  for (const [subject, path] of Object.entries(P.PATHS)) path.forEach((k, i) => {
    for (let seed = 1; seed < 40; seed++) {
      const set = P.planSet(subject, P.placeAt(subject, [], i, D0, "check"), D0, seed), ex = P.exampleFor(k, seed + 99, set.items);
      // Whatever the steps talk about has to be on the page: the numbers to compare, the clock, the bar.
      if (k.make(W.rng(1)).kind === "choice") assert.ok(ex.choices?.includes(ex.result), k.id);
      if (k.id === "m25") assert.ok(ex.clock); if (k.id === "m32") assert.ok(ex.bar);
      const mine = set.items.filter((x) => x.skill === k.id);
      assert.ok(ex.steps.length >= 2 && ex.result, k.id);
      // Adding 1, making 10 and doubles have only nine problems each, so their example can repeat one.
      if (!["m1", "m3", "m4"].includes(k.id) && !mine[0].written && !["Which is more?", "What time is it?", "Which number is more?", "How much is colored in?"].includes(mine[0].display)) assert.ok(!mine.some((x) => [x.passage, x.display].filter(Boolean).join("\n").replace(/\s/g, "") === ex.problem.replace(/\s/g, "")), `${k.id}: ${ex.problem}`);
    }
  });
});

test("the working level is described against the school grade", () => {
  assert.equal(P.aheadText(2, "1st grade"), "Working on 2nd grade skills, 1 grade ahead of school");
  assert.equal(P.aheadText(3, "1st grade"), "Working on 3rd grade skills, 2 grades ahead of school");
  assert.equal(P.aheadText(1, "1st grade"), "Working on 1st grade skills");
  assert.equal(P.aheadText(1, null), "Working on 1st grade skills");
});

test("only a parent can move a child, and the child's screen is checked every time", async () => {
  const src = await readFile(new URL(`${dir}path-actions.ts`, import.meta.url), "utf8");
  const part = (name) => src.slice(src.indexOf(`function ${name}`), src.indexOf("\nexport ", src.indexOf(`function ${name}`) + 5) >>> 0);
  for (const f of ["openPath", "stepCheck", "savePath"]) assert.match(part(f), /childScreenAccess\(childId\)/, f);
  assert.match(part("setPathPlace"), /childForGuardian\(svc, childId, userId\)/);
  assert.ok(!/childScreenAccess/.test(part("setPathPlace")));
  const sql = await readFile(new URL("../supabase/migrations/20261225_child_path.sql", import.meta.url), "utf8");
  for (const t of ["child_path_skills", "child_path_sets"]) assert.match(sql, new RegExp(`${t}\\s+enable row level security`));
  assert.match(sql, /revoke all on hub\.child_path_skills, hub\.child_path_sets from public, anon, authenticated/);
});
