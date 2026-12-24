export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/server";
import { getFamilyCalendarEvents, getMonthGridRange, getWeekRange } from "@/lib/familyCalendar";
import { getUserTimezone } from "@/lib/timezone";
import { IOSScreen, LargeTitle, TabBar } from "@/components/ios";
import { FamilyTabs } from "../_components/FamilyTabs";
import CalendarClient from "./_components/CalendarClient";

export default async function FamilyCalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; date?: string }>;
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

  return (
    <IOSScreen>
      <LargeTitle title="Family" />
      <FamilyTabs current="Calendar" />

      <div style={{ padding: "14px 16px 0" }}>
        <CalendarClient
          view={view}
          anchorDate={anchorDate}
          todayStr={todayStr}
          rangeStart={start}
          rangeEnd={end}
          events={events}
          members={members.map((m) => ({ id: m.id, label: m.label }))}
        />
      </div>

      <div style={{ height: 12 }} />
      <TabBar current="family" currentUserId={user.id} sourceApp="hub" />
    </IOSScreen>
  );
}
