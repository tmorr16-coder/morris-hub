import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { decrypt } from "@/lib/finance/encryption";
import { fetchPublicText } from "@/lib/net/safe-fetch";
import { feedUrl, isOutlookHost, parseFeed, type FeedEvent } from "./ical-feed";

const FRESH_MS = 5 * 60_000;
const cache = new Map<string, { at: number; text: string }>();
export const feeds = () => (createServiceClient() as any).schema("hub").from("calendar_feeds"); // eslint-disable-line @typescript-eslint/no-explicit-any

/** A problem worded for the person. `gone` when the address itself has stopped working. */
export class FeedError extends Error { constructor(message: string, readonly gone = false) { super(message); } }

/** Fetches one calendar. Throws with a message fit to show; never mentions the address. */
export async function readFeed(url: string): Promise<string> {
  const feed = feedUrl(url);
  if (!feed) throw new FeedError("That isn’t a Google or Outlook calendar address.");
  const { url: safe, source } = feed, outlook = source === "Outlook";
  const hit = cache.get(safe);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.text;
  // The address is a key, so it only goes to the company that issued it. Google
  // never redirects; Outlook may, but only between its own addresses.
  const r = await fetchPublicText(safe, { timeoutMs: 6000, maxBytes: 8_000_000, headers: { Accept: "text/calendar" }, ...(outlook ? { maxRedirects: 2, allow: isOutlookHost } : { maxRedirects: 0 }) }).catch(() => null);
  if (!r) throw new FeedError(outlook ? "Outlook didn’t answer. If this keeps happening, check the calendar is still published." : "Google Calendar didn’t answer.");
  if (r.status === 404 || r.status === 403 || (outlook && [400, 401, 410].includes(r.status))) throw new FeedError(outlook ? "Outlook says this address no longer works. The calendar may have been unpublished." : "Google says this address no longer works. It may have been reset.", true);
  if (!r.ok || r.truncated || !r.text.includes("BEGIN:VCALENDAR")) throw new FeedError(`${outlook ? "Outlook" : "Google Calendar"} sent something unexpected.`);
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
    catch (e) { problem = e instanceof FeedError ? e.message : "This calendar couldn’t be read."; }
    if (problem !== f.problem) await feeds().update({ problem, checked_at: new Date().toISOString() }).eq("id", f.id).eq("user_id", userId);
    return events.map((e) => ({ ...e, id: `${e.id}@${f.id}`, key: `${e.id}|${e.date}|${e.time}`, calendar: f.name }));
  }));
  // The same meeting on two calendars shows once, from the one that says what it is.
  const once = new Map<string, FeedEvent & { calendar: string }>();
  for (const { key, ...e } of lists.flat()) { const had = once.get(key); if (!had || (had.title === "Busy" && e.title !== "Busy")) once.set(key, e); }
  return [...once.values()];
}
