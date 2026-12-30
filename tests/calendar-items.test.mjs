import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
import ICAL from "ical.js";

async function load(path, deps = {}) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
  const exports = {};
  new Function("require", "exports", outputText)((id) => { if (!(id in deps)) throw Error(id); return deps[id]; }, exports);
  return exports;
}
const C = await load("../lib/calendar-items.ts", { "./day-brief": await load("../lib/day-brief.ts"), "./google-add": await load("../lib/google-add.ts") });
const F = await load("../lib/ical-feed.ts", { "ical.js": { default: ICAL } });
const NY = "America/New_York";
const it = (o) => ({ kind: "event", id: "00000000-0000-4000-8000-000000000001", title: "Choir", date: "2027-01-05", endDate: null, time: "19:00", endTime: null, tz: NY, repeat: "once", location: "", notes: "", family: false, ...o });

test("a typed line becomes a title, day, time and repeat", () => {
  const today = "2026-12-30"; // a Wednesday
  const q = (s) => { const r = C.parseQuick(s, today); return [r.title, r.date, r.time, r.endTime, r.repeat, r.kind]; };
  const cases = {
    "Dentist Tuesday at 3pm": ["Dentist", "2027-01-05", "15:00", null, null, null],
    "Dinner with Sam Friday 6:30": ["Dinner with Sam", "2027-01-01", "18:30", null, null, null],
    "Dinner at 6 with Sam tomorrow": ["Dinner with Sam", "2026-12-31", "18:00", null, null, null],
    "Church every Sunday at 10am": ["Church", "2027-01-03", "10:00", null, "weekly", null],
    "Mom's birthday March 4": ["Mom's birthday", "2027-03-04", null, null, null, "date"],
    "Conference Jan 12, 2028 9am-5pm": ["Conference", "2028-01-12", "09:00", "17:00", null, null],
    "Lunch 1/8 11-1pm": ["Lunch", "2027-01-08", "11:00", "13:00", null, null],
    "Practice next Friday from 4 to 5:30pm": ["Practice", "2027-01-08", "16:00", "17:30", null, null],
    "remind me to call the bank tomorrow at 9am": ["Call the bank", "2026-12-31", "09:00", null, null, "reminder"],
    "todo: buy milk": ["buy milk", null, null, null, null, "todo"],
    "Rent every month": ["Rent", null, null, null, "monthly", null],
    "Trip in 2 weeks": ["Trip", "2027-01-13", null, null, null, null],
    "Movie tonight at 8pm": ["Movie", "2026-12-30", "20:00", null, null, null],
    "Lunch at noon on Saturday": ["Lunch", "2027-01-02", "12:00", null, null, null],
    // Words that only look like dates or times stay in the title.
    "Buy sun screen": ["Buy sun screen", null, null, null, null, null],
    "Get 1/2 gallon of milk": ["Get 1/2 gallon of milk", null, null, null, null, null],
    "Pick up 7 Eleven order": ["Pick up 7 Eleven order", null, null, null, null, null],
    "May calls about the car": ["May calls about the car", null, null, null, null, null],
    "Feb 30 party": ["Feb 30 party", null, null, null, null, null],
    "Tomorrow": ["Tomorrow", "2026-12-31", null, null, null, null],
  };
  for (const [s, want] of Object.entries(cases)) assert.deepEqual(q(s), want, s);
});

test("repeats land on the right days, however far away", () => {
  const o = (e, a, b) => C.occurrences(it(e), a, b);
  assert.deepEqual(o({ repeat: "weekly" }, "2027-03-01", "2027-03-31"), ["2027-03-02", "2027-03-09", "2027-03-16", "2027-03-23", "2027-03-30"]);
  assert.deepEqual(o({ repeat: "biweekly" }, "2027-01-01", "2027-02-05"), ["2027-01-05", "2027-01-19", "2027-02-02"]);
  assert.deepEqual(o({ date: "2027-01-31", repeat: "monthly" }, "2027-02-01", "2027-04-30"), ["2027-02-28", "2027-03-31", "2027-04-30"]);
  assert.deepEqual(o({ date: "1960-02-29", repeat: "yearly" }, "2027-01-01", "2028-12-31"), ["2027-02-28", "2028-02-29"]);
  assert.deepEqual(o({ date: "2026-12-30", endDate: "2027-01-02" }, "2027-01-01", "2027-01-31"), ["2026-12-30"]);
  assert.deepEqual(o({ repeat: "daily" }, "2026-12-01", "2027-01-06"), ["2027-01-05", "2027-01-06"]);
  assert.equal(C.nextDay(it({ date: "1960-03-04", repeat: "yearly" }), "2026-12-30"), "2027-03-04");
});

test("times hold through zones and clock changes", () => {
  assert.equal(C.zonedIso("2027-01-05", "19:00", NY), "2027-01-06T00:00:00.000Z");
  assert.equal(C.zonedIso("2027-07-05", "19:00", NY), "2027-07-05T23:00:00.000Z");
  assert.deepEqual(C.wallClock("2027-01-06T00:00:00Z", NY), { date: "2027-01-05", time: "19:00" });
  assert.equal(C.whenText(it({ endTime: "20:00", repeat: "weekly" }), "2027-01-05", true), "Tue, Jan 5, 2027, 7:00 PM to 8:00 PM EST, every week");
});

test("calendar files read back the same in a calendar app", () => {
  const read = (l, a, b) => F.parseFeed(C.icsFile(l, "Morris Hub"), a, b, NY).events.map((e) => [e.title, e.date, e.time]);
  assert.deepEqual(read([it({ repeat: "weekly" })], "2027-03-08", "2027-03-22"), [["Choir", "2027-03-09", "19:00"], ["Choir", "2027-03-16", "19:00"]]); // clocks change Mar 14
  assert.deepEqual(read([it({ date: "2027-01-31", time: null, repeat: "monthly" })], "2027-02-01", "2027-04-30").map((e) => e[1]), ["2027-02-28", "2027-03-31", "2027-04-30"]);
  assert.deepEqual(read([it({ date: "2028-02-29", time: null, repeat: "yearly" })], "2029-01-01", "2032-12-31").map((e) => e[1]), ["2029-02-28", "2030-02-28", "2031-02-28", "2032-02-29"]);
  assert.deepEqual(read([it({ time: null, endDate: "2027-01-07" })], "2027-01-01", "2027-01-31").map((e) => e[1]), ["2027-01-05", "2027-01-06", "2027-01-07"]);
  assert.equal(C.rrule(it({ date: "2027-01-30", repeat: "monthly" })), "FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1");
  const odd = "Bring: chips, dip; and \\ napkins\nBEGIN:VEVENT " + "é🎂".repeat(60);
  const file = C.icsFile([it({ title: odd })]);
  assert.ok(file.split("\r\n").every((l) => Buffer.byteLength(l) <= 75));
  assert.equal(F.parseFeed(file, "2027-01-01", "2027-01-31", NY).events[0].title, odd);
  assert.equal(C.icsFile([]).match(/VEVENT/), null);
});

test("the Google link carries the zone, repeat and an end past midnight", () => {
  const u = new URL(C.itemGoogleLink(it({ time: "21:00", endTime: "01:00", repeat: "weekly", location: "Hall" })));
  assert.equal(u.searchParams.get("dates"), "20270105T210000/20270106T010000");
  assert.equal(u.searchParams.get("ctz"), NY); assert.equal(u.searchParams.get("recur"), "RRULE:FREQ=WEEKLY"); assert.equal(u.searchParams.get("location"), "Hall");
  assert.equal(new URL(C.itemGoogleLink(it({ time: null, endDate: "2027-01-07" }))).searchParams.get("dates"), "20270105/20270108");
  assert.equal(C.itemGoogleLink(it({ kind: "todo", date: null, time: null })), null);
});
