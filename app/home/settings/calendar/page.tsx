export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/server";
import { feeds } from "@/lib/calendar-feeds";
import { IOSScreen, LargeTitle, TabBar } from "@/components/ios";
import CalendarConnect from "./_components/CalendarConnect";

export default async function CalendarSettingsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  // The address itself stays on the server.
  const { data } = await feeds().select("id, name, problem").eq("user_id", user.id).order("created_at"); // scoping-ok: user-scoped read
  return (
    <IOSScreen>
      <LargeTitle title="Google Calendar" />
      <CalendarConnect list={(data ?? []) as { id: string; name: string; problem: string | null }[]} />
      <TabBar current="family" currentUserId={user.id} sourceApp="hub" />
    </IOSScreen>
  );
}
