"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/supabase/server";
import { getUserTimezone } from "@/lib/timezone";
import { decrypt, encrypt } from "@/lib/finance/encryption";
import { feeds, readFeed } from "@/lib/calendar-feeds";
import { calendarSettingsUrl, googleFeedUrl, parseFeed, publicFeedUrl, sharedCalendarId } from "@/lib/ical-feed";

const refresh = () => { for (const p of ["/home", "/home/family", "/home/family/calendar", "/home/family/together", "/home/settings/calendar"]) revalidatePath(p); };

/** Checks the address really opens a calendar before keeping it, encrypted. */
export async function connectCalendar(raw: string): Promise<{ error?: string; settings?: string; name?: string; upcoming?: number }> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again first." };
  const given = String(raw ?? "").slice(0, 600);
  // A share link only names a calendar. That's enough if the calendar is public.
  const direct = googleFeedUrl(given), shared = direct ? null : sharedCalendarId(given);
  const url = direct ?? (shared && publicFeedUrl(shared));
  if (!url) return { error: "That isn’t the right address. It starts with https://calendar.google.com/calendar/ical/ and ends with basic.ics." };
  const { data } = await feeds().select("id, url_enc").eq("user_id", user.id); // scoping-ok: user-scoped read
  const mine = (data ?? []) as { id: string; url_enc: string }[];
  if (mine.length >= 6) return { error: "You can connect up to six calendars. Remove one first." };
  if (mine.some((f) => { try { return decrypt(f.url_enc) === url; } catch { return false; } })) return { error: "That calendar is already connected." };
  const tz = getUserTimezone(user.user_metadata);
  const day = (n: number) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(Date.now() + n * 86_400_000));
  let read: ReturnType<typeof parseFeed>;
  try { read = parseFeed(await readFeed(url), day(0), day(30), tz); }
  catch (e) {
    if (shared && e instanceof Error && /no longer works/.test(e.message)) return { error: "That’s a share link. It says which calendar, but it doesn’t let the app read a private one. Use the calendar’s secret address instead.", settings: calendarSettingsUrl(shared) };
    return { error: e instanceof Error && /Google/.test(e.message) ? e.message : "That calendar couldn’t be read. Try again." };
  }
  const name = (read.name ?? "Google Calendar").slice(0, 80);
  const { error } = await feeds().insert({ user_id: user.id, name, url_enc: encrypt(url), checked_at: new Date().toISOString() });
  if (error) return { error: "That didn’t save. Try again." };
  refresh();
  return { name, upcoming: read.events.length };
}

export async function disconnectCalendar(id: string): Promise<{ error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again first." };
  const { error } = await feeds().delete().eq("id", id).eq("user_id", user.id);
  if (error) return { error: "That didn’t save. Try again." };
  refresh();
  return {};
}
