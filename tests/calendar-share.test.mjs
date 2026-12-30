// What a stranger with a link can reach, and what the owner's actions allow.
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
const items = await load("../lib/calendar-items.ts", { "./day-brief": await load("../lib/day-brief.ts"), "./google-add": await load("../lib/google-add.ts") });
const ME = "11111111-1111-4111-8111-111111111111", OTHER = "22222222-2222-4222-8222-222222222222", EV = "33333333-3333-4333-8333-333333333333";

/** Just enough of the query builder to hold rows and honour eq, in and is. */
function database(db, fail = {}) {
  const from = (t) => {
    let act = "read", body = null; const where = [];
    const q = { select: () => q, order: () => q, limit: () => q, or: () => q, not: () => q, gte: () => q,
      insert: (b) => { act = "insert"; body = b; return q; }, update: (b) => { act = "update"; body = b; return q; }, delete: () => { act = "delete"; return q; },
      eq: (k, v) => { where.push((r) => r[k] === v); return q; }, in: (k, v) => { where.push((r) => v.includes(r[k])); return q; }, is: (k, v) => { where.push((r) => (r[k] ?? null) === v); return q; },
      maybeSingle: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; }, then: (ok, no) => Promise.resolve(run()).then(ok, no) };
    const run = () => {
      if (fail[t]) return { data: null, error: { message: "down" } };
      const rows = (db[t] ??= []), hit = rows.filter((r) => where.every((w) => w(r)));
      if (act === "insert") { const r = { id: EV, ...body }; rows.push(r); return { data: [r], error: null }; }
      if (act === "update") hit.forEach((r) => Object.assign(r, body));
      if (act === "delete") db[t] = rows.filter((r) => !hit.includes(r));
      return { data: hit, error: null };
    };
    return q;
  };
  return { createServiceClient: () => ({ schema: () => ({ from }), auth: { admin: { getUserById: async () => ({ data: { user: null } }) } } }) };
}
async function app(db, user = ME, fail) {
  const store = await load("../lib/calendar-store.ts", { "server-only": {}, "@/lib/supabase/server": database(db, fail), "./timezone": { DEFAULT_TIMEZONE: "America/New_York" }, "./calendar-items": items });
  const act = await load("../app/home/family/calendar/actions.ts", { "node:crypto": await import("node:crypto"), "next/cache": { revalidatePath() {} }, "@/lib/supabase/server": { getCurrentUser: async () => user && { id: user } }, "@/lib/timezone": { getUserTimezone: () => "America/New_York" }, "@/lib/site-url": { publicOrigin: () => "https://x.test" }, "@/lib/calendar-store": store, "@/lib/calendar-items": items });
  return { store, act };
}
const input = { kind: "event", title: " Recital ", date: "2027-01-05", endDate: null, time: "19:00", endTime: null, repeat: "once", location: "Hall", notes: "", family: false };

test("add, share, stop sharing", async () => {
  const db = {}, { store, act } = await app(db);
  assert.equal((await act.saveItem(input)).item.title, "Recital");
  const { url } = await act.shareItem("event", EV), token = url.split("/").pop();
  assert.equal((await act.shareItem("event", EV)).url, url); // the same link each time
  assert.equal((await store.sharedItem(token)).title, "Recital");
  assert.equal(await store.feedItems(token), null); // an item's link never opens the calendar
  assert.deepEqual(await act.stopSharing("event", EV), {});
  assert.equal(await store.sharedItem(token), null);
});

test("nobody can touch or share what isn't theirs", async () => {
  const db = { calendar_events: [{ id: EV, user_id: OTHER, title: "Private" }] };
  const { act } = await app(db);
  assert.ok((await act.shareItem("event", EV)).error);
  assert.ok((await act.saveItem({ ...input, id: EV })).error);
  await act.deleteItem("event", EV);
  assert.equal(db.calendar_events[0].title, "Private");
  assert.equal(db.calendar_shares?.length ?? 0, 0);
  const out = await app(db, null);
  for (const r of [out.act.saveItem(input), out.act.shareItem("event", EV), out.act.feedLink("mine"), out.act.deleteItem("event", EV)]) assert.ok((await r).error);
});

test("bad input is refused or cleaned", async () => {
  const { act } = await app({});
  for (const bad of [{ ...input, title: " " }, { ...input, date: "2027-02-30" }, { ...input, kind: "toString" }, { ...input, id: "x" }, null]) assert.ok((await act.saveItem(bad)).error);
  const { item } = await act.saveItem({ ...input, time: "25:00", endDate: "2026-01-01", repeat: "hourly" });
  assert.deepEqual([item.time, item.endDate, item.repeat], [null, null, "once"]);
});

test("a shared calendar has only what it should, and says so when it can't be read", async () => {
  const base = { user_id: ME, kind: "event", starts_on: "2027-01-05", ends_on: null, start_time: null, end_time: null, tz: "America/New_York", repeat: "once", location: "", notes: "" };
  const db = { calendar_events: [{ ...base, id: "a", title: "Mine only", is_household: false }, { ...base, id: "b", title: "For all", is_household: true }, { ...base, id: "c", user_id: OTHER, title: "Theirs", is_household: true }] };
  const { store, act } = await app(db);
  const read = async (k) => (await store.feedItems((await act.feedLink(k)).url.split("/").at(-2))).items.map((i) => i.title);
  assert.deepEqual(await read("mine"), ["Mine only", "For all"]);
  assert.deepEqual(await read("family"), ["For all"]);
  const token = db.calendar_shares[0].token;
  assert.equal(await store.sharedItem(token), null);
  const broken = await app(db, ME, { todos: true });
  await assert.rejects(broken.store.feedItems(token)); // never a short list that looks complete
  await act.stopFeed("mine");
  assert.equal(await store.feedItems(token), null);
});
