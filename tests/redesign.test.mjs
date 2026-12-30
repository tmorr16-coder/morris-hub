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
const B = await load("../lib/finance/bills.ts");
const F = await load("../lib/finance/free-to-spend.ts", { "./insights": insights, "./bills": B });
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

test("finance PIN: hashing, unlocks and lockout", async () => {
  const P = await import("../lib/finance/pin-core.ts");
  const S = "server-secret", a = await P.hashPin("294817", S), b = await P.hashPin("294817", S);
  assert.notEqual(a.hash, b.hash);
  assert.ok(!JSON.stringify(a).includes("294817"));
  assert.ok(await P.checkPin("294817", a.salt, a.hash, S));
  assert.ok(!(await P.checkPin("294818", a.salt, a.hash, S)));
  assert.ok(!(await P.checkPin("294817", a.salt, a.hash, "other-secret"))); // the table alone isn't enough
  const f = { userId: "u1", sessionId: "s1", version: "v1" }, now = 1_800_000_000_000, t = P.makeUnlock(f, now, S);
  assert.equal(P.readUnlock(t, f, now + 1000, S), now + P.UNLOCK_MS);
  assert.equal(P.readUnlock(t, f, now + P.UNLOCK_MS, S), null);
  for (const other of [{ userId: "u2" }, { sessionId: "s2" }, { version: "v2" }]) assert.equal(P.readUnlock(t, { ...f, ...other }, now, S), null);
  assert.equal(P.readUnlock(t.replace(/^\d+/, String(now + P.UNLOCK_MS - 5)), f, now, S), null); // edited time
  assert.equal(P.readUnlock(P.makeUnlock(f, now + 9e9, S), f, now, S), null);
  for (const bad of [undefined, "", "x.y", "123"]) assert.equal(P.readUnlock(bad, f, now, S), null);
  assert.deepEqual([4, 5, 6, 7, 50].map(P.lockMinutes), [0, 5, 15, 45, 1440]);
  for (const weak of ["111111", "123456", "987654", "121212", "123123", "1234", "12345a"]) assert.ok(P.pinProblem(weak), weak);
  assert.equal(P.pinProblem("294817"), null);
  for (const n of ["https://evil.test", "//evil.test", "/finance//evil.test", "/home", "/finance/../home", "/financeevil"]) assert.equal(P.safeNext(n), "/finance/dashboard");
  assert.equal(P.safeNext("/finance/tax/estimate"), "/finance/tax/estimate");
});

test("every way into finance data asks for the PIN", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const files = (d) => readdirSync(d, { recursive: true }).map((f) => `${d}/${f}`);
  for (const f of files("app/api/finance").filter((f) => f.endsWith("route.ts") && !f.includes("plaid/sync"))) {
    const s = readFileSync(f, "utf8");
    assert.equal((s.match(/await lockedResponse\(/g) ?? []).length, (s.match(/export async function (GET|POST|PUT|PATCH|DELETE)/g) ?? []).length, f);
  }
  for (const f of files("app/finance").filter((f) => f.endsWith("page.tsx") && !/(no-access|finance\/page\.tsx)$/.test(f))) assert.match(readFileSync(f, "utf8"), /requireFinanceAccess\(|await loadPlan\(\)/, f);
  // Anything outside Money that reads finance tables has to ask too, or be on this list with a reason.
  const known = new Set(["app/home/settings/privacy/page.tsx" /* a count of shares */, "app/home/admin/status/page.tsx" /* sync health, admins only */]);
  for (const f of files("app").filter((f) => /\.tsx?$/.test(f) && !/^app\/(finance|api\/finance|api\/cron)\//.test(f))) {
    const s = readFileSync(f, "utf8");
    if (/schema\(["']finance["']\)/.test(s) && !known.has(f)) assert.match(s, /financeLocked\(|lockedResponse\(/, f);
    assert.ok(!/finance_pin["'\s]*[),:]/.test(s) || f === "app/api/account/export/route.ts" /* strips it */, `${f} reads the old PIN`);
  }
});

test("api.bible chapters parse into verses, and a translation is never swapped", async () => {
  const { readFileSync } = await import("node:fs"); const ts = (await import("typescript")).default;
  const js = ts.transpileModule(readFileSync("lib/bible-api.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const B = await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
  const v = (n) => ({ name: "verse", type: "tag", attrs: { number: String(n), style: "v" }, items: [{ type: "text", text: String(n) }] });
  const t = (text, n) => ({ type: "text", text, ...(n ? { attrs: { verseId: `ROM.8.${n}` } } : {}) });
  const para = (style, ...items) => ({ name: "para", type: "tag", attrs: { style }, items });
  const out = B.parseAbsContent([para("s1", t("A heading")), para("p", v(1), t("First part,", 1)), para("q1", { name: "char", type: "tag", attrs: { style: "wj" }, items: [t("second part.", 1)] }, { name: "note", type: "tag", items: [t("a footnote")] }), para("p", v(2), t("Next "), t("verse."))], "Romans", "ROM.8");
  assert.deepEqual(out.map((x) => [x.id, x.reference, x.text]), [["ROM.8.1", "Romans 8:1", "First part, second part."], ["ROM.8.2", "Romans 8:2", "Next verse."]]);
  assert.deepEqual(B.parseAbsContent(undefined, "Romans", "ROM.8"), []);
  const saved = globalThis.fetch, key = process.env.BIBLE_API_KEY; let asked = 0; delete process.env.BIBLE_API_KEY;
  globalThis.fetch = async () => { asked++; return new Response("{}", { status: 200 }); };
  try {
    const niv = B.KNOWN_VERSIONS.find((x) => x.abbreviation === "NIV").id;
    await assert.rejects(B.fetchChapter(niv, "ROM", 8)); assert.equal(asked, 0);
    assert.deepEqual(B.offeredVersions().map((x) => x.abbreviation), ["KJV", "ASV", "WEB", "YLT"]);
  } finally { globalThis.fetch = saved; if (key) process.env.BIBLE_API_KEY = key; }
});

test("bills: month ends, paid, autopay, found ones, and skipping", async () => {
  assert.deepEqual([0, 1, 2, 3].map((n) => B.occurrence("2026-12-31", "month", n)), ["2026-12-31", "2027-01-31", "2027-02-28", "2027-03-31"]);
  assert.equal(B.occurrence("2028-02-29", "year", 1), "2029-02-28");
  const b = (o) => ({ id: "1", name: "Water", amount: 84, every: "month", next_due: "2026-12-20", kind: "bill", autopay: false, on_card: false, match_key: null, ...o });
  const r = (o) => ({ key: "water co", merchant: "Water Co", category: "Utilities", cadence: "Monthly", variable: false, amount: 80, lastAmount: 84, monthlyCost: 84, status: "active", nextExpected: "2026-12-29", priceChange: null, accountId: "chk", ...o });
  const day = "2026-12-24";
  assert.deepEqual(B.upcoming([b()], [], day, 45).map((x) => [x.date, x.overdue]), [["2026-12-20", true], ["2027-01-20", false]]);
  assert.deepEqual(B.upcoming([b({ autopay: true })], [], day, 45).map((x) => x.date), ["2027-01-20"]);
  assert.equal(B.upcoming([], [r()], day, 45, new Set(["chk"])).length, 2);
  assert.ok(B.upcoming([], [r({ accountId: "card" })], day, 10, new Set(["chk"]))[0].onCard);
  assert.deepEqual(B.upcoming([b({ kind: "skip", match_key: "water co" })], [r()], day, 45), []);
  assert.equal(B.upcoming([b({ match_key: "water co" })], [r()], day, 10).length, 1); // never counted twice
  assert.equal(B.upcoming([b({ every: "once", next_due: "2027-01-02" })], [], day, 45).length, 1);
  assert.equal(B.afterPaid(b()), "2027-01-20");
  assert.equal(B.savedPayday([b({ kind: "paycheck", every: "2weeks", next_due: "2026-12-10" })], day), "2027-01-07");
  assert.equal(B.subscriptions([], [r({ category: "Entertainment", lastAmount: 18.99, priceChange: 4 })])[0].wentUp, 4);
});

test("calendar feeds: repeats, moved and cancelled events, zones and all-day", async () => {
  const { googleAddLink } = await load("../lib/google-add.ts");
  const { parseFeed, googleFeedUrl } = await load("../lib/ical-feed.ts", { "ical.js": await import("ical.js") });
  const ny = "BEGIN:VTIMEZONE\r\nTZID:America/New_York\r\nBEGIN:STANDARD\r\nDTSTART:19701101T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU\r\nTZOFFSETFROM:-0400\r\nTZOFFSETTO:-0500\r\nEND:STANDARD\r\nBEGIN:DAYLIGHT\r\nDTSTART:19700308T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU\r\nTZOFFSETFROM:-0500\r\nTZOFFSETTO:-0400\r\nEND:DAYLIGHT\r\nEND:VTIMEZONE\r\n";
  const ev = (...l) => `BEGIN:VEVENT\r\nDTSTAMP:20260101T000000Z\r\n${l.join("\r\n")}\r\nEND:VEVENT\r\n`;
  const cal = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:x\r\nX-WR-CALNAME:Sample Family\r\n${ny}` + [
    ev("UID:a", "SUMMARY:Choir", "DTSTART;TZID=America/New_York:20260902T190000", "DTEND;TZID=America/New_York:20260902T200000", "RRULE:FREQ=WEEKLY;BYDAY=WE", "EXDATE;TZID=America/New_York:20261230T190000"),
    ev("UID:a", "SUMMARY:Choir (moved)", "RECURRENCE-ID;TZID=America/New_York:20270106T190000", "DTSTART;TZID=America/New_York:20270107T183000", "DTEND;TZID=America/New_York:20270107T193000"),
    ev("UID:b", "SUMMARY:School break", "DTSTART;VALUE=DATE:20261223", "DTEND;VALUE=DATE:20261226"),
    ev("UID:c", "SUMMARY:Flight", "DTSTART:20261226T013000Z", "DTEND:20261226T040000Z"),
    ev("UID:d", "SUMMARY:Gone", "STATUS:CANCELLED", "DTSTART:20261226T013000Z"),
  ].join("") + "END:VCALENDAR\r\n";
  const { name, events } = parseFeed(cal, "2026-12-24", "2027-01-14", "America/Indianapolis");
  assert.equal(name, "Sample Family");
  assert.deepEqual(events.map((e) => [e.date, e.time, e.title]), [
    ["2026-12-24", null, "School break"], ["2026-12-25", null, "School break"], ["2026-12-25", "20:30", "Flight"],
    ["2027-01-07", "18:30", "Choir (moved)"], ["2027-01-13", "19:00", "Choir"]]);
  const ok = "https://calendar.google.com/calendar/ical/abc%40group.calendar.google.com/private-0123abcd/basic.ics";
  assert.equal(googleFeedUrl(` ${ok} `), ok);
  for (const bad of ["http://calendar.google.com/calendar/ical/a/private-1/basic.ics", "https://evil.test/calendar/ical/a/private-1/basic.ics", "https://calendar.google.com.evil.test/calendar/ical/a/private-1/basic.ics", "https://calendar.google.com/calendar/u/0/r", "nope"]) assert.equal(googleFeedUrl(bad), null, bad);
  const { sharedCalendarId, publicFeedUrl, calendarSettingsUrl } = await load("../lib/ical-feed.ts", { "ical.js": await import("ical.js") });
  const link = "https://calendar.google.com/calendar/u/0?cid=c2FtcGxlQGV4YW1wbGUuY29t";
  for (const same of [link, calendarSettingsUrl("sample@example.com"), "https://calendar.google.com/calendar/embed?src=sample%40example.com&ctz=UTC"]) assert.equal(sharedCalendarId(same), "sample@example.com", same);
  for (const bad of [link.replace("google.com", "google.com.evil.test"), "https://calendar.google.com/calendar/u/0/r", "https://calendar.google.com/calendar/u/0?cid=%%%", "https://calendar.google.com/calendar/u/0?cid=Li4vLi4vQGE"]) assert.equal(sharedCalendarId(bad), null, bad);
  assert.equal(googleFeedUrl(publicFeedUrl("en.usa#holiday@group.v.calendar.google.com")), "https://calendar.google.com/calendar/ical/en.usa%23holiday%40group.v.calendar.google.com/public/basic.ics");
  assert.match(googleAddLink({ title: "Date night", date: "2027-01-01", time: "23:00" }), /dates=20270101T230000%2F20270102T010000/);
});

const OUT_WORK = "https://outlook.office365.com/owa/calendar/0123abcd@example.com/4567ef/calendar.ics";
const OUT_HOME = "https://outlook.live.com/owa/calendar/00000000-1111/2222-3333/cid-ABCDEF/calendar.ics";

test("outlook calendars: which links count, names, and each file's own time zones", async () => {
  const I = await load("../lib/ical-feed.ts", { "ical.js": await import("ical.js") });
  for (const ok of [OUT_WORK, OUT_HOME]) assert.deepEqual(I.feedUrl(` ${ok.replace("https:", "webcal:")} `), { url: ok, source: "Outlook" });
  for (const bad of [OUT_WORK.replace("https:", "http:"), OUT_WORK.replace("office365.com", "office365.com.evil.test"), OUT_WORK.replace("outlook.", "outlook.office365.com@evil.test/"), OUT_WORK.replace(".com/owa", ".com:8443/owa"), OUT_WORK.replace(".ics", ".html"), "https://outlook.live.com/owa/calendar/../../x/calendar.ics", "https://outlook.live.com/calendar/0/view/month", "nope"]) assert.equal(I.feedUrl(bad), null, bad);
  assert.ok(I.isOtherOutlookLink(OUT_HOME.replace(".ics", ".html")) && !I.isOtherOutlookLink(OUT_HOME) && !I.isOtherOutlookLink("https://evil.test/calendar.html"));
  assert.deepEqual([["", "Calendar", []], ["", "Calendar", ["Outlook calendar"]], ["Work", "Calendar", ["work"]], ["", "Team", []], ["", null, []]].map((x) => I.feedName(x[0], x[1], "Outlook", x[2])), ["Outlook calendar", "Outlook calendar 2", "Work 2", "Team", "Outlook calendar"]);
  // Outlook uses Windows zone names, dated from 1601. Two files can give one name different meanings.
  const file = (std, dst) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nX-WR-CALNAME:Calendar\r\nBEGIN:VTIMEZONE\r\nTZID:Customized Time Zone\r\nBEGIN:STANDARD\r\nDTSTART:16010101T020000\r\nTZOFFSETFROM:${dst}\r\nTZOFFSETTO:${std}\r\nRRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=1SU;BYMONTH=11\r\nEND:STANDARD\r\nBEGIN:DAYLIGHT\r\nDTSTART:16010101T020000\r\nTZOFFSETFROM:${std}\r\nTZOFFSETTO:${dst}\r\nRRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=2SU;BYMONTH=3\r\nEND:DAYLIGHT\r\nEND:VTIMEZONE\r\nBEGIN:VEVENT\r\nUID:s\r\nSUMMARY:Standup\r\nDTSTART;TZID=Customized Time Zone:20270308T090000\r\nDTEND;TZID=Customized Time Zone:20270308T093000\r\nRRULE:FREQ=WEEKLY;UNTIL=20270322T130000Z;INTERVAL=1;BYDAY=MO;WKST=SU\r\nX-MICROSOFT-CDO-BUSYSTATUS:BUSY\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
  const at = (text) => I.parseFeed(text, "2027-03-01", "2027-03-31", "America/New_York").events.map((e) => [e.date, e.time]);
  assert.deepEqual(at(file("-0500", "-0400")), [["2027-03-08", "09:00"], ["2027-03-15", "09:00"], ["2027-03-22", "09:00"]]);
  assert.equal(at(file("-0800", "-0700"))[0][1], "12:00");
});

test("two outlook calendars connect beside each other, and a shared meeting shows once", async () => {
  process.env.TOKEN_ENCRYPTION_KEY = "ab".repeat(32);
  const enc = await load("../lib/finance/encryption.ts", { crypto: await import("node:crypto") });
  const ical = await load("../lib/ical-feed.ts", { "ical.js": await import("ical.js") });
  const day = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10), stamp = day.replaceAll("-", "");
  const ev = (uid, title, h) => `BEGIN:VEVENT\r\nUID:${uid}\r\nSUMMARY:${title}\r\nDTSTART:${stamp}T${h}0000Z\r\nEND:VEVENT\r\n`;
  const cal = (...e) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nX-WR-CALNAME:Calendar\r\n${e.join("")}END:VCALENDAR\r\n`;
  const texts = { [OUT_WORK]: cal(ev("m", "Busy", 17), ev("w", "Review", 18)), [OUT_HOME]: cal(ev("m", "Lunch with Sam", 17), ev("h", "Dentist", 19)) };
  const rows = []; let status = 200;
  const table = () => { const q = { select: () => q, update: (v) => (Object.assign(rows[0], v), q), delete: () => q, eq: () => q, insert: async (r) => (rows.push({ id: String(rows.length), problem: null, ...r }), { error: null }), then: (r) => r({ data: rows, error: null }) }; return q; };
  const fetchPublicText = async (u, o) => { assert.ok(o.allow(new URL("https://outlook.office.com/x")) && !o.allow(new URL("https://login.microsoftonline.com/")) && !o.allow(new URL("http://outlook.office.com/x"))); return { ok: status === 200, status, text: texts[u], truncated: false }; };
  const lib = await load("../lib/calendar-feeds.ts", { "server-only": {}, "@/lib/supabase/server": { createServiceClient: () => ({ schema: () => ({ from: table }) }) }, "@/lib/finance/encryption": enc, "@/lib/net/safe-fetch": { fetchPublicText }, "./ical-feed": ical });
  const act = await load("../app/home/settings/calendar/actions.ts", { "next/cache": { revalidatePath() {} }, "@/lib/supabase/server": { getCurrentUser: async () => ({ id: "u" }) }, "@/lib/timezone": { getUserTimezone: () => "UTC" }, "@/lib/finance/encryption": enc, "@/lib/calendar-feeds": lib, "@/lib/ical-feed": ical });
  assert.match((await act.connectCalendar(OUT_WORK.replace(".ics", ".html"))).error, /ICS link/);
  status = 404;
  assert.match((await act.connectCalendar(OUT_WORK)).error, /unpublished/);
  assert.equal(rows.length, 0);
  status = 200;
  assert.deepEqual(await act.connectCalendar(OUT_WORK, "Work"), { name: "Work", upcoming: 2 });
  assert.deepEqual(await act.connectCalendar(OUT_HOME), { name: "Outlook calendar", upcoming: 2 });
  assert.match((await act.connectCalendar(OUT_HOME)).error, /already connected/);
  assert.ok(!JSON.stringify(rows).includes("owa"));
  const shown = await lib.feedEvents("u", day, day, "UTC");
  assert.deepEqual(shown.map((e) => [e.title, e.time, e.calendar]).sort(), [["Dentist", "19:00", "Outlook calendar"], ["Lunch with Sam", "17:00", "Outlook calendar"], ["Review", "18:00", "Work"]]);
  assert.equal(new Set(shown.map((e) => e.id)).size, 3);
});

test("trip plans: cleaned on the way in, and packing follows the trip", async () => {
  const P = await load("../lib/trip-plan.ts");
  const c = P.cleanPlan({ pack: [{ id: "a", t: " Hat ", on: 1 }, { t: "no id" }, "x"], days: [{ id: "d", d: "2027-03-01", time: "25:00", t: "Zoo" }, { id: "e", d: "soon", t: "x" }], budget: "-5", costs: [{ id: "c", t: "Car", amount: "120.555" }, { id: "f", t: "Bad", amount: "x" }], extra: 1 });
  assert.deepEqual(c, { pack: [{ id: "a", t: "Hat", w: "Other", on: true }], days: [{ id: "d", d: "2027-03-01", time: null, t: "Zoo" }], budget: null, costs: [{ id: "c", t: "Car", amount: 120.56 }] });
  assert.deepEqual(P.cleanPlan(null), P.EMPTY_PLAN);
  const fly = P.suggestPacking(5, [{ kind: "flight", start_tz: "America/New_York", end_tz: "Europe/Paris" }], false).map((x) => x.t);
  assert.ok(fly.includes("Passport") && fly.includes("6 tops"));
  assert.ok(!P.suggestPacking(5, [], true).some((x) => /Boarding|Passport|3\.4/.test(x.t)));
  const Y = await load("../lib/year-plan.ts");
  assert.deepEqual(["2026-09-30", "2026-10-01", "2027-01-05"].map(Y.planYear), [2026, 2027, 2027]);
});

test("medicine schedules and task groups follow the day", async () => {
  const M = await load("../lib/meds.ts");
  assert.deepEqual(M.dosesOn("Daily · PM", "2026-12-24"), [{ slot: 0, label: "Evening" }]);
  assert.equal(M.dosesOn("Twice daily", "2026-12-24").length, 2);
  assert.equal(M.dosesOn("Weekly · Thu", "2026-12-24").length, 1); // a Thursday
  assert.deepEqual(M.dosesOn("Weekly · Fri", "2026-12-24"), []);
  assert.equal(M.nextDay("Weekly · Thu", "2026-12-24"), "2026-12-31");
  assert.deepEqual(M.dosesOn("As needed", "2026-12-24"), []);
  assert.equal(M.scheduleWords("Weekly · Tue"), "Every Tuesday");
  const K = await load("../lib/task-list.ts", { "./day-brief": await load("../lib/day-brief.ts") });
  const b = (date) => K.bucketOf({ date }, "2026-12-24");
  assert.deepEqual(["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-31", "2027-01-01", null].map(b), ["Late", "Today", "Tomorrow", "Next 7 days", "Later", "No date"]);
  assert.equal(K.dateIn("2026-12-25T03:00:00Z", "America/Indianapolis"), "2026-12-24");
});

test("connecting a calendar keeps the address encrypted and off the page", async () => {
  process.env.TOKEN_ENCRYPTION_KEY = "ab".repeat(32);
  const enc = await load("../lib/finance/encryption.ts", { crypto: await import("node:crypto") });
  const ical = await load("../lib/ical-feed.ts", { "ical.js": await import("ical.js") });
  const url = "https://calendar.google.com/calendar/ical/a%40group.calendar.google.com/private-0123abcd/basic.ics";
  const soon = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10).replaceAll("-", "");
  const text = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:x\r\nX-WR-CALNAME:Sample Family\r\nBEGIN:VEVENT\r\nUID:1\r\nSUMMARY:Recital\r\nDTSTART:${soon}T170000Z\r\nDTEND:${soon}T180000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
  const rows = []; let fetched = 0, status = 200, expected = url;
  const table = () => { const q = { select: () => q, update: (v) => (Object.assign(rows[0], v), q), delete: () => q, eq: () => q, insert: async (r) => (rows.push({ id: "1", problem: null, ...r }), { error: null }), then: (r) => r({ data: rows, error: null }) }; return q; };
  const lib = await load("../lib/calendar-feeds.ts", { "server-only": {}, "@/lib/supabase/server": { createServiceClient: () => ({ schema: () => ({ from: table }) }) }, "@/lib/finance/encryption": enc, "@/lib/net/safe-fetch": { fetchPublicText: async (u, o) => { fetched++; assert.equal(u, expected); assert.equal(o.maxRedirects, 0); return { ok: status === 200, status, text, truncated: false }; } }, "./ical-feed": ical });
  const act = await load("../app/home/settings/calendar/actions.ts", { "next/cache": { revalidatePath() {} }, "@/lib/supabase/server": { getCurrentUser: async () => ({ id: "u" }) }, "@/lib/timezone": { getUserTimezone: () => "America/Indianapolis" }, "@/lib/finance/encryption": enc, "@/lib/calendar-feeds": lib, "@/lib/ical-feed": ical });
  assert.match((await act.connectCalendar("https://calendar.google.com/calendar/u/0/r")).error, /isn’t the right address/);
  assert.equal(fetched, 0);
  // A share link: a private calendar gets directions, a public one just connects.
  const share = "https://calendar.google.com/calendar/u/0?cid=c2FtcGxlQGV4YW1wbGUuY29t";
  expected = "https://calendar.google.com/calendar/ical/sample%40example.com/public/basic.ics"; status = 404;
  const priv = await act.connectCalendar(share);
  assert.match(priv.error, /share link/);
  assert.equal(priv.settings, "https://calendar.google.com/calendar/r/settings/calendar/c2FtcGxlQGV4YW1wbGUuY29t");
  assert.equal(rows.length, 0);
  status = 200;
  assert.deepEqual(await act.connectCalendar(share), { name: "Sample Family", upcoming: 1 });
  rows.length = 0; expected = url;
  const r = await act.connectCalendar(url);
  assert.deepEqual(r, { name: "Sample Family", upcoming: 1 });
  assert.ok(!JSON.stringify([rows, r]).includes("private-"));
  assert.equal(enc.decrypt(rows[0].url_enc), url);
  assert.match((await act.connectCalendar(url)).error, /already connected/);
  const day = `${soon.slice(0, 4)}-${soon.slice(4, 6)}-${soon.slice(6)}`;
  assert.deepEqual((await lib.feedEvents("u", day, day, "America/Indianapolis")).map((e) => [e.title, e.time, e.calendar]), [["Recital", "12:00", "Sample Family"]].map((x) => [x[0], new Date(`${day}T17:00:00Z`).toLocaleTimeString("en-GB", { timeZone: "America/Indianapolis", hour: "2-digit", minute: "2-digit" }), x[2]]));
});

test("the computer layout leaves phones alone", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../app/desktop.css", import.meta.url), "utf8");
  const phone = css.slice(0, css.indexOf("@media"));
  assert.match(phone, /\.cols.*\.col.*\{ display: contents; \}/); // wrappers have no box on a phone
  assert.match(phone, /\.side-nav \{ display: none; \}/);
  const layout = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  assert.ok(layout.indexOf("./desktop.css") > layout.indexOf("./redesign.css"));
  assert.ok(!/^\s*orientation:/m.test(readFileSync(new URL("../app/manifest.ts", import.meta.url), "utf8")));
});
