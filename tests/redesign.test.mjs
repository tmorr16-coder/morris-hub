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
const S = await load("../lib/scripture.ts", { "./bible-verses": await load("../lib/bible-verses.ts") });
const spending = await load("../lib/finance/spending.ts");
const insights = await load("../lib/finance/insights.ts", { "./spending": spending });
const F = await load("../lib/finance/free-to-spend.ts", { "./insights": insights });
const T = await load("../lib/trip-tasks.ts");
const C = await load("../lib/career-steps.ts");
const N = await load("../lib/news-sections.ts", { "@anthropic-ai/sdk": { default: class {} }, "next/cache": { unstable_cache: (f) => f }, "@/lib/models": { MODEL_FAST: "x" } });
const one = (s) => { const p = S.parsePassage(s); return p && S.passageLabel(p); };
const many = (s) => S.parsePassages(s).found.map(S.passageLabel);

test("the book list matches BIBLE_BOOKS and the verse counts", async () => {
  const src = await readFile(new URL("../lib/bible-api.ts", import.meta.url), "utf8");
  const ids = [...src.matchAll(/\{ id: "([0-9A-Z]{3})", name: "([^"]+)",\s*chapters: (\d+)/g)];
  assert.equal(ids.length, 66);
  ids.forEach(([, id, name, ch], i) => {
    assert.deepEqual([S.BOOKS[i].id, S.BOOKS[i].name], [id, name]);
    assert.equal(S.chapterCount(i), Number(ch), name);
  });
});
test("verse counts match the text files", async () => {
  for (const b of [0, 18, 44, 63, 65]) {
    const { t } = JSON.parse(await readFile(new URL(`../public/bible/kjv/${b}.json`, import.meta.url), "utf8"));
    t.forEach((c, i) => assert.equal(c.length, S.verseCount(b, i + 1), `${S.BOOKS[b].name} ${i + 1}`));
  }
});
test("shorthand lands on the right verse", () => {
  const cases = { "rom 8 28": "Romans 8:28", rom828: "Romans 8:28", jn316: "John 3:16", "1 cor 13 4-7": "1 Corinthians 13:4-7", "1co13:4": "1 Corinthians 13:4", "jude 3": "Jude 1:3", "iii john 4": "3 John 1:4", "II Tim 1:7": "2 Timothy 1:7", "ps 23": "Psalm 23", "song 2 1": "Song of Solomon 2:1", "i john 4 8": "1 John 4:8" };
  for (const [k, v] of Object.entries(cases)) assert.equal(one(k), v, k);
  for (const bad of ["rom 17 1", "xyz 3 4", "john 3 99", "", "hello"]) assert.equal(one(bad), null, bad);
});
test("a sermon can have several scriptures", () => {
  assert.deepEqual(many("luke 15 11-24, rom 5 8 and ps 23"), ["Luke 15:11-24", "Romans 5:8", "Psalm 23"]);
  assert.deepEqual(many("rom 8 28, 31; 12 1"), ["Romans 8:28", "Romans 8:31", "Romans 12:1"]);
  assert.deepEqual(many("rom 8 28 1 cor 13 4-7 ii tim 1 7"), ["Romans 8:28", "1 Corinthians 13:4-7", "2 Timothy 1:7"]);
  assert.deepEqual(many("rom 8 28, rom 8 28"), ["Romans 8:28"]);
  assert.deepEqual(S.parsePassages("gen 1 1, zzz 3").unknown, ["zzz 3"]);
  assert.deepEqual(S.splitTail("john 3 16, ro"), { head: "john 3 16, ", tail: "ro" });
});
test("stored keys round-trip, and a bad key is refused", () => {
  for (const s of ["luke 15 11-24", "ps 23", "3 john 4"]) assert.equal(S.passageLabel(S.fromKey(S.passageKey(S.parsePassage(s)))), one(s));
  for (const k of ["ROM.99.1", "ZZZ.1.1", "ROM", "<b>"]) assert.equal(S.fromKey(k), null, k);
});
test("notes link references without catching ordinary words", () => {
  const found = (t) => S.linkPassages(t).filter((p) => p.passage).map((p) => S.passageLabel(p.passage));
  assert.deepEqual(found("See Psalm 103:13 and Rom 5:8, room 12."), ["Psalm 103:13", "Romans 5:8"]);
  assert.deepEqual(found("Romans 8:28; 12:1 at 7:30 PM. Mark 4 of us."), ["Romans 8:28", "Romans 12:1"]);
  assert.deepEqual(found("Romans 8:28; 7:30 PM"), ["Romans 8:28"]);
  const text = "Read Genesis 50:20 today";
  assert.equal(S.linkPassages(text).map((p) => p.text).join(""), text);
});

const trip = { name: "Orlando", depart_date: "2027-03-20", return_date: "2027-03-25" };
const flight = (id, start) => ({ id, kind: "flight", start_at: start, start_tz: "America/Indianapolis", carrier: "DL", number: id });
const hotel = (from, to) => ({ kind: "hotel", start_at: `${from}T20:00:00Z`, end_at: to && `${to}T15:00:00Z`, start_tz: "America/New_York", end_tz: "America/New_York" });
const task = (l, k) => l.find((t) => t.key === k);
test("a trip knows which flight and which night is missing", () => {
  const l = T.tripTasks(trip, [flight("1", "2027-03-20T13:00:00Z"), hotel("2027-03-20", "2027-03-24")]);
  assert.equal(task(l, "flight_out").done, true);
  assert.equal(task(l, "flight_home").done, false);
  assert.equal(task(l, "stay").title, "Find a room for Wednesday, Mar 24");
  assert.equal(T.nextTask(l).key, "time_off");
  assert.deepEqual(l.map((t) => t.due), [...l.map((t) => t.due)].sort());
});
test("a late flight counts on its local day, and ticks are kept", () => {
  // 11:30 PM on the 25th in Indianapolis is already the 26th in UTC.
  const l = T.tripTasks(trip, [flight("1", "2027-03-20T13:00:00Z"), flight("2", "2027-03-26T03:30:00Z"), hotel("2027-03-20", "2027-03-25")], { time_off: true });
  assert.equal(task(l, "flight_home").done, true);
  assert.equal(task(l, "checkin_2").due, "2027-03-24");
  assert.equal(task(l, "stay").done, true);
  assert.equal(task(l, "time_off").done, true);
});
test("driving drops the flights, and no dates means no tasks", () => {
  const l = T.tripTasks(trip, [], { not_flying: true });
  assert.equal(task(l, "flight_out"), undefined);
  assert.ok(task(l, "tires"));
  assert.deepEqual(T.tripTasks({ name: "Someday" }, []), []);
  assert.equal(T.dueLabel("2026-12-20", "2026-12-24"), "Do this now");
  assert.equal(T.dueLabel("2027-03-19", "2026-12-24"), "By Mar 19, 2027");
});

const tx = (date, amount, name, account_id = "chk", primary = null) => ({ id: date + name, account_id, date, amount, name, merchant_name: name, pending: false, personal_finance_category: primary && { primary }, category: null });
test("free to spend is checking minus what's due before payday", () => {
  const l = [];
  for (const d of ["2026-10-22", "2026-11-05", "2026-11-19", "2026-12-03", "2026-12-17"]) l.push(tx(d, -3900, "ACME PAYROLL", "chk", "INCOME"));
  for (const d of ["2026-09-27", "2026-10-27", "2026-11-27"]) l.push(tx(d, 1640, "HOME MORTGAGE", "chk", "RENT_AND_UTILITIES"));
  for (const d of ["2026-10-01", "2026-11-01", "2026-12-01"]) l.push(tx(d, 70, "FIBER NET", "chk", "RENT_AND_UTILITIES"));
  for (const d of ["2026-09-28", "2026-10-28", "2026-11-28"]) l.push(tx(d, 18.99, "VIDEO STREAM", "card", "ENTERTAINMENT"));
  const r = F.freeToSpend({ checking: 6240, cashAccountIds: new Set(["chk"]), txns: l, today: "2026-12-24" });
  assert.equal(r.payday, "2026-12-31");
  assert.deepEqual(r.due.map((d) => d.name), ["Home Mortgage"]); // the card's bill waits for the card; internet is after payday
  assert.equal(r.free, 4600);
});
test("the credit card payment is held back too", () => {
  const l = ["2026-10-28", "2026-11-28"].map((d, i) => tx(d, 1700 + i * 100, "CHASE CREDIT CRD AUTOPAY", "chk", "LOAN_PAYMENTS"));
  l.push(tx("2026-12-01", 500, "TRANSFER TO SAVINGS", "chk", "TRANSFER_OUT"));
  const r = F.freeToSpend({ checking: 3000, cashAccountIds: new Set(["chk"]), txns: l, today: "2026-12-24" });
  assert.deepEqual(r.due, [{ name: "Credit card payment", amount: 1750, date: "2026-12-29", estimated: true }]);
  assert.equal(r.free, 1250);
});
test("no paycheck rhythm falls back to two weeks, and a job that ended isn't expected", () => {
  assert.equal(F.freeToSpend({ checking: 100, cashAccountIds: new Set(), txns: [], today: "2026-12-24" }).until, "2027-01-07");
  const old = ["2026-06-04", "2026-06-18", "2026-07-02"].map((d) => tx(d, -900, "OLD JOB", "chk", "INCOME"));
  assert.equal(F.nextPayday(old, "2026-12-24"), null);
});

test("career: one next step, gaps by type, and who's overdue", () => {
  const goals = [{ id: "a", title: "A", status: "active" }, { id: "b", title: "B", status: "paused" }];
  const steps = [{ id: "1", goal_id: "a", title: "Later", target_date: null, completed: false, kind: 70 }, { id: "2", goal_id: "a", title: "Soon", target_date: "2027-01-02", completed: false, kind: 20 }, { id: "3", goal_id: "b", title: "Paused", target_date: "2026-01-01", completed: false }];
  assert.equal(C.nextStep(goals, steps).step.title, "Soon");
  assert.deepEqual(C.missingKinds(steps.slice(0, 2)), [10]);
  assert.deepEqual(C.missingKinds([steps[2]]), []);
  assert.equal(C.goalStatus([steps[2]], "2026-12-24").late, true);
  assert.equal(C.dueIn("monthly", "2026-11-13", "2026-12-24"), -11);
  assert.equal(C.dueIn("as_needed", null, "2026-12-24"), null);
  assert.deepEqual(C.balance({ 70: 0, 20: 0, 10: 0 }).rows.map((r) => r.pct), [0, 0, 0]);
});

test("news keeps only stories whose link the search returned", () => {
  const reply = `Here: [{"headline":"Real","summary":"s","source":"A","url":"https://www.a.com/x/?utm=1","when":""},{"headline":"Made up","url":"https://a.com/nope"},{"headline":"Again","url":"https://a.com/x"},{"headline":"Bad","url":"javascript:alert(1)"}]`;
  assert.deepEqual(N.readStories(reply, ["https://a.com/x"]).map((s) => s.headline), ["Real"]);
  assert.deepEqual(N.readStories("no json here", ["https://a.com/x"]), []);
});

test("the day leads with the thing that matters", async () => {
  const { dayBrief, overlaps, minsInTz, minsOfClock, clockLabel, daySortKey } = await import("../lib/day-brief.ts");
  const d = (id, label, mins) => ({ id, label, mins, time: mins === null ? "Due today" : clockLabel(mins) });
  const day = [d("a", "Vendor call", 840), d("b", "School pickup", 860), d("c", "Dinner", 1110), d("t", "Form", null)];
  assert.equal(overlaps(day).length, 1);
  assert.equal(dayBrief(day, [], 600).text, "Vendor call at 2:00 PM runs close to School pickup at 2:20 PM.");
  assert.equal(dayBrief(day, [], 900).text, "Next up: Dinner at 6:30 PM."); // the clash is over
  assert.equal(dayBrief(day, [{ id: "x", title: "Pay water bill.", severity: "urgent" }], 900).text, "Pay water bill is still waiting.");
  assert.equal(dayBrief([], [], 0).kind, "clear");
  assert.equal(minsInTz("2026-12-25T00:30:00Z", "America/Indianapolis"), 19 * 60 + 30);
  assert.equal(clockLabel(minsOfClock("07:00:00")), "7:00 AM");
  assert.equal(clockLabel(0), "12:00 AM");
  assert.ok(daySortKey("2026-12-24", 1439) < daySortKey("2026-12-24", null));
});

test("open evenings are Fridays and Saturdays with nothing after five", async () => {
  const { openEvenings, isDateNight, yelpSearch } = await import("../lib/date-nights.ts");
  const ev = [{ date: "2026-12-25", time: "18:00", title: "Dinner" }, { date: "2026-12-26", time: "10:00", title: "Errand" }, { date: "2027-01-01", time: null, title: "Due" }];
  assert.deepEqual(openEvenings(ev, "2026-12-24", 2), ["2026-12-26", "2027-01-01", "2027-01-02"]);
  assert.ok(isDateNight("Date night: Dinner") && !isDateNight("Update nightly"));
  assert.equal(yelpSearch("Bowling", " Fishers, IN "), "https://www.yelp.com/search?find_desc=Bowling&find_loc=Fishers%2C+IN");
});
