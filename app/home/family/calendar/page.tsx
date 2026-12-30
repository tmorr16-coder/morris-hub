export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/server";
import { getFamilyCalendarEvents, getMonthGridRange, getWeekRange } from "@/lib/familyCalendar";
import { getUserTimezone } from "@/lib/timezone";
import Link from "next/link";
import { hub } from "@/lib/calendar-store";
import { feeds } from "@/lib/calendar-feeds";
import { IOSScreen, LargeTitle, TabBar } from "@/components/ios";
import { FamilyTabs } from "../_components/FamilyTabs";
import CalendarClient from "./_components/CalendarClient";

export default async function FamilyCalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; date?: string; add?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const userTz = getUserTimezone(user.user_metadata);

  const params = await searchParams;
  const view = params.view === "week" ? "week" : "month";
  const todayStr = new Date().toLocaleDateString("sv", { timeZone: userTz });
  const anchorDate = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : todayStr;

  const { start, end } = view === "week" ? getWeekRange(anchorDate) : getMonthGridRange(anchorDate);
  const { events, members } = await getFamilyCalendarEvents(user.id, start, end, userTz);

  const [{ data: google }, { data: shares }] = await Promise.all([
    feeds().select("name, problem").eq("user_id", user.id), // scoping-ok: user-scoped read
    hub("calendar_shares").select("kind, item_id").eq("user_id", user.id).in("kind", ["event", "todo", "reminder"]), // scoping-ok: user-scoped read
  ]);
  const cals = (google ?? []) as { name: string; problem: string | null }[];

  return (
    <IOSScreen>
      <LargeTitle title="Family" />
      <FamilyTabs current="Calendar" />

      <div style={{ padding: "14px 16px 0" }}>
        <CalendarClient
          key={typeof params.add === "string" ? `add:${params.add}` : "calendar"}
          tz={userTz}
          add={typeof params.add === "string" ? params.add.slice(0, 200) : undefined}
          shared={((shares ?? []) as { kind: string; item_id: string }[]).map((s) => `${s.kind}:${s.item_id}`)}
          view={view}
          anchorDate={anchorDate}
          todayStr={todayStr}
          rangeStart={start}
          rangeEnd={end}
          events={events}
          members={members.map((m) => ({ id: m.id, label: m.label }))}
        />
        <div className="plain-card" style={{ marginTop: 16 }}>
          <Link className="line" href="/home/family/calendar/share">
            <span className="line-main"><b>Share your calendar</b><small>See it in Google, or let others follow it</small></span>
            <span className="text-btn" aria-hidden>Open</span>
          </Link>
          <Link className="line" href="/home/settings/calendar">
            <span className="line-main"><b>Google and Outlook calendars</b><small style={cals.some((c) => c.problem) ? { color: "var(--danger)" } : undefined}>{cals.find((c) => c.problem)?.problem ?? (cals.length ? `Showing ${cals.map((c) => c.name).join(", ")}` : "Show their events here too")}</small></span>
            <span className="text-btn" aria-hidden>{cals.length ? "Change" : "Connect"}</span>
          </Link>
        </div>
      </div>

      <div style={{ height: 12 }} />
      <TabBar current="family" currentUserId={user.id} sourceApp="hub" />
    </IOSScreen>
  );
}
