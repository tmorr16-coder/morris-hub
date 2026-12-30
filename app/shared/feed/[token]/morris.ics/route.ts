import { feedItems } from "@/lib/calendar-store";
import { icsFile } from "@/lib/calendar-items";

export const dynamic = "force-dynamic";

/** A calendar to subscribe to. Google and Apple ask for it again on their own schedule. */
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
  const feed = await feedItems((await params).token).catch((e) => { console.error("[calendar feed]", e instanceof Error ? e.message : e); return undefined; });
  if (feed === undefined) return new Response("Try again later.", { status: 503, headers: { ...headers, "Retry-After": "600" } });
  if (!feed) return new Response("This link is no longer available.", { status: 404, headers });
  return new Response(icsFile(feed.items, feed.kind === "family" ? "Morris Family" : "Morris Hub"), { headers: { ...headers, "Content-Type": "text/calendar; charset=utf-8" } });
}
