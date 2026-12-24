export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import { getUserTimezone } from "@/lib/timezone";
import { planYear } from "@/lib/year-plan";
import type { Step } from "@/lib/career-steps";
import { LargeTitle } from "@/components/ios";
import YearPlanClient, { type PlanGoal } from "./_components/YearPlanClient";

export default async function YearPlanPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = (createServiceClient() as any).schema("career");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: getUserTimezone(user.user_metadata) }).format(new Date());
  const year = planYear(today), since = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;

  const [plan, goals, steps, work, talks, learned] = await Promise.all([
    db.from("year_plans").select("proud, stop, focus, done").eq("user_id", user.id).eq("year", year).maybeSingle(), // scoping-ok: user-scoped read
    db.from("career_goals").select("id, title, status, target_date").eq("user_id", user.id).order("target_date", { ascending: true, nullsFirst: false }), // scoping-ok: user-scoped read
    db.from("career_milestones").select("*").eq("user_id", user.id), // scoping-ok: user-scoped read
    db.from("career_experiences").select("*").eq("user_id", user.id).gte("experience_date", since).order("experience_date", { ascending: false }), // scoping-ok: user-scoped read
    db.from("career_interactions").select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("interaction_date", since), // scoping-ok: user-scoped read
    db.from("career_learning").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("status", "completed").gte("end_date", since), // scoping-ok: user-scoped read
  ]);
  const all = (goals.data ?? []) as PlanGoal[], done = ((steps.data ?? []) as Step[]);
  const recent = done.filter((s) => s.completed && (s.completed_at ?? "").slice(0, 10) >= since);
  const wins = ((work.data ?? []) as { id: string; title?: string; description?: string | null; experience_date: string }[]).filter((w) => w.title).slice(0, 4);

  return (
    <div className="ios-scroll">
      <LargeTitle title={`Plan ${year}`} />
      <YearPlanClient year={year} goals={all.filter((g) => ["active", "paused"].includes(g.status))} steps={done}
        initial={plan.data ? { ...plan.data, year } : null}
        back={{ work: (work.data ?? []).length, talks: talks.count ?? 0, learned: learned.count ?? 0, steps: recent.length, finished: all.filter((g) => g.status === "completed" || g.status === "done").length, wins: wins.map((w) => ({ id: w.id, title: w.title!, date: w.experience_date })) }} />
    </div>
  );
}
