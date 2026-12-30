export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isCurrentUserAdmin } from "@/lib/supabase/auth-utils";
import Link from "next/link";
import { feeds } from "@/lib/calendar-feeds";
import { LargeTitle } from "@/components/ios";
import { getUserTimezone } from "@/lib/timezone";
import AppearanceAccount from "./_components/AppearanceAccount";
import GeneralSettings from "./_components/GeneralSettings";

// Live connection status for the three fitness integrations. Fully defensive —
// any missing table just reports "Not connected" rather than throwing.
async function fitnessStatus(userId: string, isAdmin: boolean) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createAdminClient() as any;
  let oura = false, withings = false, apple = false;
  try {
    const { data } = await db.from("oura_tokens").select("access_token").eq("user_id", userId).maybeSingle();
    oura = !!data?.access_token;
  } catch { /* table may not exist */ }
  // The shared OURA_ACCESS_TOKEN env var is the owner's personal token — only
  // count it as connected for an admin, never for a new/standard user.
  if (!oura && isAdmin && process.env.OURA_ACCESS_TOKEN) oura = true;
  try {
    const { data } = await db.from("withings_tokens").select("updated_at").eq("user_id", userId).maybeSingle();
    withings = data != null;
  } catch { /* table may not exist */ }
  try {
    const { count } = await db.from("apple_health_metrics").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("source", "apple_health");
    apple = (count ?? 0) > 0;
  } catch { /* table may not exist */ }
  return { oura, withings, apple };
}

export default async function SettingsHubPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const email = user.email ?? "";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const name = ((user.user_metadata as any)?.full_name as string | undefined) ?? email.split("@")[0] ?? "You";
  const initial = (name[0] ?? "U").toUpperCase();

  const isAdmin = await isCurrentUserAdmin();
  const [fit, cal] = await Promise.all([fitnessStatus(user.id, isAdmin), feeds().select("id").eq("user_id", user.id)]); // scoping-ok: user-scoped read
  const calendars = (cal.data ?? []).length as number;

  const row = (title: string, sub: string, href: string, status?: boolean) => (
    <Link key={title} href={href} className="line"><span className="line-main"><b>{title}</b>{sub && <small>{sub}</small>}</span>{status === undefined ? null : status ? <span className="muted">Connected</span> : <span className="text-btn" aria-hidden>Connect</span>}</Link>
  );
  const sec = (title: string, rows: React.ReactNode) => <section className="stack"><h2 className="sec-title">{title}</h2><div className="plain-card">{rows}</div></section>;

  return (
    <div className="ios-scroll">
      <LargeTitle title="Settings" />
      <div className="page-pad stack stack--lg">
        <div className="row-between" style={{ justifyContent: "flex-start" }}>
          <span aria-hidden className="today-avatar">{initial}</span>
          <span className="line-main"><b>{name}</b><small className="muted" style={{ overflowWrap: "anywhere" }}>{email}</small></span>
        </div>
        <div className="flow">
        {sec("Family and home", <>
          {row("Family", "Who’s in it and what they see", "/home/settings/family")}
          {row("Google and Outlook calendars", calendars ? `${calendars} connected` : "Show your events on Today", "/home/settings/calendar", calendars > 0)}
          {row("Today screen", "What shows, news topics, teams", "/home/settings")}
        </>)}
        {sec("Money", row("Banks and Money PIN", "Accounts, sharing, lock", "/finance/dashboard/settings"))}
        {sec("Health", <>
          {row("Oura Ring", "Sleep and readiness", "/health/settings/integrations", fit.oura)}
          {row("Withings", "Weight and body composition", "/health/settings/integrations", fit.withings)}
          {row("Apple Health", "Steps, workouts, heart rate", "/health/settings/integrations", fit.apple)}
          {row("Goals", "Calories, weight, profile", "/health/profile")}
        </>)}
        {sec("Other apps", <>
          {row("Bible", "Translation, text size, reminders", "/bible/settings")}
          {row("Read-aloud voice", "Used for Bible and study", "/home/settings/voice")}
          {row("Career", "LinkedIn and notifications", "/career/settings")}
          {row("Courses", "Reminders and study schedule", "/home/me/courses/settings")}
        </>)}
        {sec("You and your data", <>
          {row("Privacy", "Export or delete your data", "/home/settings/privacy")}
          {isAdmin && row("Access", "Who can use the app, and which parts", "/home/admin")}
        </>)}
        <div className="bleed">
          <GeneralSettings initialTimezone={getUserTimezone(user.user_metadata)} initialMoveGoal={Number((user.user_metadata as { move_goal?: number })?.move_goal) || 1300} />
          <AppearanceAccount />
        </div>
        </div>
      </div>
    </div>
  );
}
