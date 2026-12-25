export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import { getFamilyCalendarEvents } from "@/lib/familyCalendar";
import { getUserTimezone } from "@/lib/timezone";
import { eveningLabel, isDateNight, openEvenings } from "@/lib/date-nights";
import { IOSScreen, LargeTitle, TabBar } from "@/components/ios";
import { FamilyTabs } from "../_components/FamilyTabs";
import DateNightForm from "./_components/DateNightForm";

export default async function TogetherPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const tz = getUserTimezone(user.user_metadata);
  const today = new Date().toLocaleDateString("sv", { timeZone: tz });
  const end = new Date(new Date(`${today}T12:00:00Z`).getTime() + 28 * 86_400_000).toISOString().slice(0, 10);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const service = createServiceClient() as any;
  const [{ events, members }, { data: circle }] = await Promise.all([
    getFamilyCalendarEvents(user.id, today, end, tz),
    service.schema("hub").from("family_members").select("role").eq("user_id", user.id),
  ]);
  const planned = events.filter((e) => isDateNight(e.title));
  const open = openEvenings(events, today);
  const { date } = await searchParams;
  const nights = open.slice(0, 6).map((d) => ({ date: d, label: eveningLabel(d, today) }));

  return (
    <IOSScreen>
      <LargeTitle title="Family" />
      <FamilyTabs current="Together" />
      <div className="page-pad hold stack stack--lg">
        {planned.length > 0 && (
          <section className="stack">
            <h2 className="sec-title">Coming up</h2>
            <div className="plain-card">
              {planned.map((e) => <div className="line" key={e.id}><span className="line-main"><b>{e.title.replace(/^date night:\s*/i, "")}</b><small>{eveningLabel(e.date, today)}, {e.timeLabel}</small></span></div>)}
            </div>
          </section>
        )}
        <DateNightForm
          nights={nights}
          today={today}
          initial={date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= today ? date : nights[0]?.date ?? ""}
          adults={members.filter((m) => m.role !== "child").map((m) => ({ id: m.id, label: m.label }))}
          hasKids={((circle ?? []) as { role: string }[]).some((m) => m.role === "child")}
        />
      </div>
      <TabBar current="family" currentUserId={user.id} sourceApp="family" />
    </IOSScreen>
  );
}
