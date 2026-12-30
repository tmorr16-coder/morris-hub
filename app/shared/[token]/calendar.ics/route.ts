import { sharedItem } from "@/lib/calendar-store";
import { icsFile } from "@/lib/calendar-items";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const item = await sharedItem((await params).token);
  const file = item?.date && icsFile([item]);
  if (!file) return new Response("This link is no longer available.", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(file, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="calendar.ics"', "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
