export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import { travelConfigured } from "@/lib/travel-search";
import { whenLabel, type Trip } from "@/lib/trips";
import { dueLabel, nextTask, tripTasks } from "@/lib/trip-tasks";
import { getUserTimezone } from "@/lib/timezone";
import { LargeTitle, Group, Cell, IconBadge, Icons } from "@/components/ios";
import WatchList from "./_components/WatchList";

export default async function TravelPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/");

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createServiceClient() as any;
  const [{ data: prefs }, { count: loyaltyCount }, { data: upcoming }] = await Promise.all([
    db.schema("travel").from("preferences").select("home_airport").eq("user_id", user.id).maybeSingle(), // scoping-ok: user-scoped read
    db.schema("travel").from("loyalty_programs").select("id", { count: "exact", head: true }).eq("user_id", user.id), // scoping-ok: user-scoped read
    // Next trip that hasn't finished yet, for the hub row.
    db.schema("travel").from("trips")
      .select("*")
      .eq("user_id", user.id) // scoping-ok: user-scoped read
      .or(`return_date.gte.${new Date().toISOString().slice(0, 10)},and(return_date.is.null,depart_date.gte.${new Date().toISOString().slice(0, 10)})`)
      .order("depart_date", { ascending: true })
      .limit(1),
  ]);
  const nextTrip = upcoming?.[0] as (Trip & { id: string; checklist?: Record<string, boolean> | null }) | undefined;
  const { data: segments } = nextTrip
    ? await db.schema("travel").from("trip_segments").select("*").eq("trip_id", nextTrip.id).eq("user_id", user.id) // scoping-ok: user-scoped read
    : { data: [] };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: getUserTimezone(user.user_metadata) }).format(new Date());
  const todo = nextTrip ? nextTask(tripTasks(nextTrip, segments ?? [], nextTrip.checklist ?? {})) : null;

  const connected = travelConfigured();
  const home = prefs?.home_airport as string | undefined;

  return (
    <div className="ios-scroll">
      <LargeTitle title="Travel" subtitle={home ? `Home base · ${home}` : "Flights · hotels · rewards"} />

      {!connected && (
        <div className="ios-list" style={{ margin: "0 16px 8px", padding: 14 }}>
          <div className="ios-footnote" style={{ color: "var(--ios-label-2)", lineHeight: 1.5 }}>
            Live flight &amp; hotel search activates once a search provider token (SerpApi or Duffel) is added. Preferences,
            loyalty programs, and price alerts all work now.
          </div>
        </div>
      )}

<div className="cols"><div className="col">
      <div className="page-pad stack" style={{ paddingBottom: 0 }}>
        {nextTrip ? (
          <div className="hero hero--travel">
            <div>
              <p>Leaving {whenLabel(nextTrip.depart_date) || "soon"}</p>
              <strong>{nextTrip.name}</strong>
              <p>{todo ? `Next: ${todo.title}. ${dueLabel(todo.due, today)}` : nextTrip.depart_date ? "Everything is ready." : "Add dates to build its checklist."}</p>
            </div>
            <Link className="btn2" href={`/travel/trips/${nextTrip.id}`}>Open trip</Link>
          </div>
        ) : <p className="ios-subhead">No trips coming up. Add one with its dates and the checklist builds itself.</p>}
        <div className="two-up">
          <Link className={`btn2${nextTrip ? "" : " btn2--primary"}`} href="/travel/trips">{nextTrip ? "All trips" : "Add a trip"}</Link>
          <Link className="btn2" href="/travel/plan">Plan with Morris</Link>
        </div>
        <Link className="btn2" href="/travel/search">Search flights and hotels</Link>
      </div>

</div><div className="col">
      <Group header="Your details">
        <Cell lead={<IconBadge color="#3E6E8E"><Icons.PeopleIcon /></IconBadge>} title="Travelers" subtitle="Who you book for · from your family" href="/travel/travelers" />
        <Cell lead={<IconBadge color="#8E44AD"><Icons.SparkleIcon /></IconBadge>} title="Loyalty programs" subtitle={loyaltyCount ? `${loyaltyCount} saved` : "Add airlines, hotels, cards"} href="/travel/loyalty" />
        <Cell lead={<IconBadge color="#8E8E93"><Icons.GearIcon /></IconBadge>} title="Travel preferences" subtitle="Home airport · cabin · airlines · alerts" href="/travel/preferences" />
      </Group>

      <WatchList />

</div></div>
      <div style={{ height: 24 }} />
    </div>
  );
}
