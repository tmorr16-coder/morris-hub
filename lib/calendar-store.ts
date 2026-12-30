import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { DEFAULT_TIMEZONE } from "./timezone";
import { addDays, wallClock, type CalItem } from "./calendar-items";

/* eslint-disable @typescript-eslint/no-explicit-any */
export const hub = (table: "calendar_events" | "calendar_shares" | "reminders" | "todos") => (createServiceClient() as any).schema("hub").from(table);

export const EVENT_COLS = "id, user_id, kind, title, starts_on, ends_on, start_time, end_time, tz, repeat, location, notes, is_household";
export const eventItem = (r: any): CalItem => ({ kind: r.kind, id: r.id, title: r.title, date: r.starts_on, endDate: r.ends_on, time: r.start_time?.slice(0, 5) ?? null, endTime: r.end_time?.slice(0, 5) ?? null, tz: r.tz, repeat: r.repeat, location: r.location, notes: r.notes, family: r.is_household });
export const reminderItem = (r: any, tz: string): CalItem => ({ kind: "reminder", id: r.id, title: r.title, ...wallClock(r.due_at, tz), endDate: null, endTime: null, tz, repeat: r.recurrence ?? "once", location: "", notes: r.notes ?? "", family: !!r.is_household });
export const todoItem = (r: any, tz: string): CalItem => ({ kind: "todo", id: r.id, title: r.title, date: r.due_date, time: null, endDate: null, endTime: null, tz, repeat: "once", location: "", notes: r.notes ?? "", family: !!r.is_household });

const tzOf = async (userId: string): Promise<string> => (await (createServiceClient() as any).auth.admin.getUserById(userId)).data?.user?.user_metadata?.timezone || DEFAULT_TIMEZONE;

const TOKEN = /^[A-Za-z0-9_-]{22}$/;
/** The one item a link opens, as it is now; null once sharing stops or it's deleted. */
export async function sharedItem(token: string): Promise<CalItem | null> {
  if (!TOKEN.test(token)) return null;
  const { data: s } = await hub("calendar_shares").select("user_id, kind, item_id").eq("token", token).maybeSingle();
  if (!s || !["event", "todo", "reminder"].includes(s.kind)) return null;
  const table = s.kind === "event" ? "calendar_events" : s.kind === "todo" ? "todos" : "reminders";
  const { data: r } = await hub(table).select("*").eq("id", s.item_id).eq("user_id", s.user_id).maybeSingle();
  if (!r) return null;
  if (s.kind === "event") return eventItem(r);
  const tz = await tzOf(s.user_id);
  return s.kind === "todo" ? todoItem(r, tz) : reminderItem(r, tz);
}

export type FeedKind = "mine" | "family";
/**
 * Everything a subscribed calendar shows; null once the link is turned off.
 * Throws if any part can't be read: a calendar app takes a short list to mean
 * the rest was deleted, so it has to be told to keep what it has instead.
 */
export async function feedItems(token: string): Promise<{ kind: FeedKind; items: CalItem[] } | null> {
  if (!TOKEN.test(token)) return null;
  const { data: s, error } = await hub("calendar_shares").select("user_id, kind").eq("token", token).in("kind", ["mine", "family"]).maybeSingle();
  if (error) throw new Error(error.message);
  if (!s) return null;
  const family = s.kind === "family", tz = await tzOf(s.user_id), since = addDays(new Date().toISOString().slice(0, 10), -90);
  const only = (q: any) => (family ? q.eq("is_household", true) : q);
  const [events, reminders, todos] = await Promise.all([
    only(hub("calendar_events").select(EVENT_COLS).eq("user_id", s.user_id)).or(`repeat.neq.once,starts_on.gte.${since},ends_on.gte.${since}`).order("starts_on", { ascending: false }).limit(1000),
    // Money and medicine stay in the app.
    only(hub("reminders").select("id, title, due_at, recurrence, notes, is_household").eq("user_id", s.user_id)).is("completed_at", null).gte("due_at", `${since}T00:00:00Z`).not("source_app", "in", "(health,finance,investments)").not("category", "in", "(medication,bill)").order("due_at").limit(500),
    only(hub("todos").select("id, title, due_date, notes, is_household").eq("user_id", s.user_id)).eq("completed", false).gte("due_date", since).order("due_date").limit(500),
  ]);
  const bad = events.error ?? reminders.error ?? todos.error;
  if (bad) throw new Error(bad.message);
  return { kind: s.kind, items: [...events.data.map(eventItem), ...reminders.data.map((r: any) => reminderItem(r, tz)), ...todos.data.map((r: any) => todoItem(r, tz))] };
}
