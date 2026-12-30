"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/supabase/server";
import { getUserTimezone } from "@/lib/timezone";
import { publicOrigin } from "@/lib/site-url";
import { hub, type FeedKind } from "@/lib/calendar-store";
import { isClock, isDay, REPEATS, shareKind, zonedIso, type CalItem, type ItemKind } from "@/lib/calendar-items";

const refresh = () => { for (const p of ["/home", "/home/tasks", "/home/family", "/home/family/calendar", "/home/family/together"]) revalidatePath(p); };
const NOPE = "That didn’t save. Try again.", SIGN_IN = "Sign in again first.";
const TABLE = { event: "calendar_events", date: "calendar_events", todo: "todos", reminder: "reminders" } as const;
const isKind = (k: unknown): k is ItemKind => typeof k === "string" && Object.hasOwn(TABLE, k);
const isId = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);

/** The one token for this item or calendar, made if there isn't one yet. */
async function tokenFor(userId: string, kind: string, itemId: string): Promise<string | undefined> {
  const find = async () => (await hub("calendar_shares").select("token").eq("kind", kind).eq("item_id", itemId).eq("user_id", userId).maybeSingle()).data?.token as string | undefined;
  const had = await find();
  if (had) return had;
  const made = randomBytes(16).toString("base64url");
  const { error } = await hub("calendar_shares").insert({ token: made, user_id: userId, kind, item_id: itemId });
  return error ? find() : made;   // two taps at once: the other one made it
}

export type ItemInput = Omit<CalItem, "id" | "tz"> & { id?: string };

/** Adds an item, or changes one of the person's own. */
export async function saveItem(input: ItemInput): Promise<{ error?: string; item?: CalItem }> {
  const user = await getCurrentUser();
  if (!user) return { error: SIGN_IN };
  if (!input || !isKind(input.kind) || (input.id !== undefined && !isId(input.id))) return { error: NOPE };
  const { kind, id } = input, tz = getUserTimezone(user.user_metadata);
  const title = String(input.title ?? "").trim().slice(0, 200), notes = String(input.notes ?? "").trim().slice(0, 2000), location = String(input.location ?? "").trim().slice(0, 200);
  const date = isDay(input.date) ? input.date : null, family = input.family === true;
  const repeat = REPEATS.some(([r]) => r === input.repeat) ? input.repeat : "once";
  let time = isClock(input.time) ? input.time : null;
  if (!title) return { error: "Say what it is first." };
  if (!date && kind !== "todo") return { error: "Pick a day." };

  let row: Record<string, unknown>, item: Omit<CalItem, "id">;
  if (kind === "todo") {
    row = { title, due_date: date, notes: notes || null, is_household: family };
    item = { kind, title, date, endDate: null, time: null, endTime: null, tz, repeat: "once", location: "", notes, family };
  } else if (kind === "reminder") {
    time ??= "09:00";
    row = { title, due_at: zonedIso(date!, time, tz), recurrence: repeat, notes: notes || null, is_household: family };
    item = { kind, title, date, endDate: null, time, endTime: null, tz, repeat, location: "", notes, family };
  } else {
    if (kind === "date") time = null;
    const endDate = kind === "event" && !time && isDay(input.endDate) && input.endDate > date! ? input.endDate : null;
    const endTime = time && isClock(input.endTime) && input.endTime !== time ? input.endTime : null;
    row = { kind, title, starts_on: date, ends_on: endDate, start_time: time, end_time: endTime, tz, repeat, location, notes, is_household: family, updated_at: new Date().toISOString() };
    item = { kind, title, date, endDate, time, endTime, tz, repeat, location, notes, family };
  }

  const q = id ? hub(TABLE[kind]).update(row).eq("id", id).eq("user_id", user.id)
    : hub(TABLE[kind]).insert({ ...row, user_id: user.id, ...(kind === "reminder" ? { category: "general", source_app: "hub" } : {}) });
  const { data, error } = await q.select("id").maybeSingle();
  if (error || !data) { if (error) console.error("[calendar] save", error.message); return { error: NOPE }; }
  refresh();
  return { item: { ...item, id: data.id } };
}

/** The link for one item, made the first time it's asked for. */
export async function shareItem(kind: ItemKind, id: string): Promise<{ error?: string; url?: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: SIGN_IN };
  if (!isKind(kind) || !isId(id)) return { error: "That can’t be shared." };
  const { data: own } = await hub(TABLE[kind]).select("id").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!own) return { error: "Only the person who added it can share it." };
  const token = await tokenFor(user.id, shareKind(kind), id);
  return token ? { url: `${publicOrigin()}/shared/${token}` } : { error: "The link couldn’t be made. Try again." };
}

export async function stopSharing(kind: ItemKind, id: string): Promise<{ error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: SIGN_IN };
  if (!isKind(kind) || !isId(id)) return { error: NOPE };
  const { error } = await hub("calendar_shares").delete().eq("kind", shareKind(kind)).eq("item_id", id).eq("user_id", user.id);
  if (error) return { error: "The link is still on. Try again." };
  return {};
}

export async function deleteItem(kind: ItemKind, id: string): Promise<{ error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: SIGN_IN };
  if (!isKind(kind) || !isId(id)) return { error: NOPE };
  const { error } = await hub(TABLE[kind]).delete().eq("id", id).eq("user_id", user.id);
  if (error) return { error: "That wasn’t deleted. Try again." };
  await hub("calendar_shares").delete().eq("kind", shareKind(kind)).eq("item_id", id).eq("user_id", user.id);
  refresh();
  return {};
}

/** Turns on a calendar other apps can subscribe to, and gives its address. */
export async function feedLink(which: FeedKind): Promise<{ error?: string; url?: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: SIGN_IN };
  if (which !== "mine" && which !== "family") return { error: NOPE };
  const token = await tokenFor(user.id, which, user.id);
  return token ? { url: `${publicOrigin()}/shared/feed/${token}/morris.ics` } : { error: "The link couldn’t be made. Try again." };
}
export async function stopFeed(which: FeedKind): Promise<{ error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: SIGN_IN };
  if (which !== "mine" && which !== "family") return { error: NOPE };
  const { error } = await hub("calendar_shares").delete().eq("kind", which).eq("user_id", user.id);
  return error ? { error: "The link is still on. Try again." } : {};
}
