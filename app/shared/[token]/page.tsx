import type { Metadata } from "next";
import { cache } from "react";
import { sharedItem } from "@/lib/calendar-store";
import { itemGoogleLink, nextDay, wallClock, whenText, type CalItem } from "@/lib/calendar-items";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ token: string }> };
const load = cache(sharedItem);
const when = (i: CalItem) => whenText(i, nextDay(i, wallClock(new Date().toISOString(), i.tz).date), true);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const item = await load((await params).token);
  const robots = { index: false, follow: false }, referrer = "no-referrer" as const;
  if (!item) return { title: "Link no longer available", robots, referrer };
  const description = [when(item), item.location].filter(Boolean).join(" · ");
  return { title: item.title, description, robots, referrer, openGraph: { title: item.title, description, type: "website" } };
}

/** One shared calendar item. No account needed, and nothing else is reachable from here. */
export default async function SharedItemPage({ params }: Props) {
  const { token } = await params;
  const item = await load(token), google = item && itemGoogleLink(item);
  return (
    <div data-ui="ios"><main className="stack stack--lg" style={{ maxWidth: 560, margin: "0 auto", padding: "48px 20px", minHeight: "100dvh" }}>
      {!item ? (
        <div className="stack"><h1 className="ios-large-title">This link is no longer available</h1><p className="muted">Whoever shared it may have deleted it or stopped sharing. Ask them for a new link.</p></div>
      ) : (
        <>
          <div className="stack" style={{ gap: 8 }}>
            <p className="muted">Shared with you</p>
            <h1 className="ios-large-title" style={{ overflowWrap: "anywhere" }}>{item.title}</h1>
          </div>
          <div className="plain-card">
            <div className="line"><span className="line-main"><small>When</small><b>{when(item)}</b></span></div>
            {item.location && <a className="line" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.location)}`} target="_blank" rel="noreferrer"><span className="line-main"><small>Where</small><b>{item.location}</b></span><span className="text-btn" aria-hidden>Map</span></a>}
            {item.notes && <div className="line"><span className="line-main"><small>Notes</small><span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.notes}</span></span></div>}
          </div>
          {google && (
            <div className="stack">
              <a className="btn2 btn2--primary" href={google} target="_blank" rel="noreferrer">Add to Google Calendar</a>
              <a className="btn2" href={`/shared/${token}/calendar.ics`}>Add to Apple or Outlook</a>
              <p className="ios-footnote muted">This adds a copy. If the plan changes, check this page again.</p>
            </div>
          )}
        </>
      )}
    </main></div>
  );
}
