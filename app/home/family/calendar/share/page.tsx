export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser } from "@/lib/supabase/server";
import { publicOrigin } from "@/lib/site-url";
import { hub } from "@/lib/calendar-store";
import { IOSScreen, LargeTitle, TabBar } from "@/components/ios";
import FeedLinks from "./FeedLinks";

export default async function ShareCalendarPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { data } = await hub("calendar_shares").select("kind, token").eq("user_id", user.id).in("kind", ["mine", "family"]); // scoping-ok: user-scoped read
  const url = (k: string) => { const t = (data as { kind: string; token: string }[] | null)?.find((r) => r.kind === k)?.token; return t ? `${publicOrigin()}/shared/feed/${t}/morris.ics` : null; };
  return (
    <IOSScreen>
      <LargeTitle title="Share your calendar" />
      <FeedLinks mine={url("mine")} family={url("family")} />
      <div className="page-pad"><Link className="text-btn text-btn--start" href="/home/family/calendar">Back to the calendar</Link></div>
      <TabBar current="family" currentUserId={user.id} sourceApp="hub" />
    </IOSScreen>
  );
}
