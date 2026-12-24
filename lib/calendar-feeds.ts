import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { decrypt } from "@/lib/finance/encryption";
import { fetchPublicText } from "@/lib/net/safe-fetch";
import { googleFeedUrl, parseFeed, type FeedEvent } from "./ical-feed";

const FRESH_MS = 5 * 60_000;
const cache = new Map<string, { at: number; text: string }>();
export const feeds = () => (createServiceClient() as any).schema("hub").from("calendar_feeds"); // eslint-disable-line @typescript-eslint/no-explicit-any

/** Fetches one calendar. Throws with a message fit to show; never mentions the address. */
export async function readFeed(url: string): Promise<string> {
  const safe = googleFeedUrl(url);
  if (!safe) throw new Error("That isn’t a Google Calendar iCal address.");
  const hit = cache.get(safe);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.text;
  // Redirects are refused: the address is a key, and it only goes to Google.
  const r = await fetchPublicText(safe, { timeoutMs: 6000, maxBytes: 8_000_000, maxRedirects: 0, headers: { Accept: "text/calendar" } }).catch(() => null);
  if (!r) throw new Error("Google Calendar didn’t answer.");
  if (r.status === 404 || r.status === 403) throw new Error("Google says this address no longer works. It may have been reset.");
  if (!r.ok || r.truncated || !r.text.includes("BEGIN:VCALENDAR")) throw new Error("Google Calendar sent something unexpected.");
  if (cache.size > 50) cache.clear();
  cache.set(safe, { at: Date.now(), text: r.text });
  return r.text;
}

/** The person's connected calendars. A calendar that fails is noted and skipped: the rest of the day still shows. */
export async function feedEvents(userId: string, from: string, to: string, tz: string): Promise<(FeedEvent & { calendar: string })[]> {
  const { data, error } = await feeds().select("id, name, url_enc, problem").eq("user_id", userId); // scoping-ok: user-scoped read
  if (error || !data?.length) return [];
  const lists = await Promise.all((data as { id: string; name: string; url_enc: string; problem: string | null }[]).map(async (f) => {
    let problem: string | null = null, events: FeedEvent[] = [];
    try { events = parseFeed(await readFeed(decrypt(f.url_enc)), from, to, tz).events; }
    catch (e) { problem = e instanceof Error && /Google/.test(e.message) ? e.message : "This calendar couldn’t be read."; }
    if (problem !== f.problem) await feeds().update({ problem, checked_at: new Date().toISOString() }).eq("id", f.id).eq("user_id", userId);
    return events.map((e) => ({ ...e, calendar: f.name }));
  }));
  return lists.flat();
}
