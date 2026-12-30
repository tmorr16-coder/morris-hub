export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import { getUserTimezone } from "@/lib/timezone";
import { balance, dueIn, goalStatus, nextStep, type Step } from "@/lib/career-steps";
import { planYear } from "@/lib/year-plan";
import { dueLabel } from "@/lib/trip-tasks";
import { LargeTitle, Group, Cell, IconBadge, Icons } from "@/components/ios";
import { CareerTabs } from "./_components/CareerTabs";
import { NextStepCard } from "./_components/NextStepCard";

interface Goal { id: string; title: string; status: string; target_date: string | null; color_tag: string | null }
interface Person { id: string; name: string; meeting_frequency: string | null }

const month = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" });

export default async function CareerPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/");

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const service = createServiceClient() as any;
  const db = service.schema("career");
  const tz = getUserTimezone(user.user_metadata);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const since = new Date(Date.parse(`${today}T12:00:00Z`) - 90 * 86_400_000).toISOString().slice(0, 10);

  const year = planYear(today);
  const [goalsRes, stepsRes, peopleRes, talksRes, workRes, learnRes, yearRes, remindRes] = await Promise.all([
    db.from("career_goals").select("id, title, status, target_date, color_tag").eq("user_id", user.id).order("target_date", { ascending: true, nullsFirst: false }),
    db.from("career_milestones").select("*").eq("user_id", user.id),
    db.from("career_relationships").select("id, name, meeting_frequency").eq("user_id", user.id),
    db.from("career_interactions").select("relationship_id, interaction_date").eq("user_id", user.id).order("interaction_date", { ascending: false }).limit(500),
    db.from("career_experiences").select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("experience_date", since),
    db.from("career_learning").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("status", "completed").gte("end_date", since),
    db.from("year_plans").select("done").eq("user_id", user.id).eq("year", year).maybeSingle(), // scoping-ok: user-scoped read
    service.schema("hub").from("reminders").select("id, title, due_at").eq("user_id", user.id).eq("category", "work").is("completed_at", null).order("due_at").limit(5), // scoping-ok: user-scoped read
  ]);

  const goals = (goalsRes.data ?? []) as Goal[];
  const steps = (stepsRes.data ?? []) as Step[];
  const people = (peopleRes.data ?? []) as Person[];
  const talks = (talksRes.data ?? []) as { relationship_id: string; interaction_date: string | null }[];
  const reminders = (remindRes.data ?? []) as { id: string; title: string; due_at: string }[];
  const active = goals.filter((g) => g.status === "active");
  const next = nextStep(goals, steps);

  const last = new Map<string, string>();
  for (const t of talks) if (t.interaction_date && !last.has(t.relationship_id)) last.set(t.relationship_id, t.interaction_date);
  const overdue = people.map((p) => ({ p, due: dueIn(p.meeting_frequency, last.get(p.id), today) }))
    .filter((x): x is { p: Person; due: number } => x.due !== null && x.due <= 0).sort((a, b) => a.due - b.due);

  // What was actually done in 90 days. It used to count every relationship ever
  // saved, so "people" looked healthy without a single conversation.
  const did = (k: number) => steps.filter((s) => s.completed && s.kind === k && (s.completed_at ?? "").slice(0, 10) >= since).length;
  const bal = balance({
    70: (workRes.count ?? 0) + did(70),
    20: talks.filter((t) => (t.interaction_date ?? "") >= since).length + did(20),
    10: (learnRes.count ?? 0) + did(10),
  });

  return (
    <div className="ios-scroll">
      <LargeTitle title="Career" avatarInitial={(user.user_metadata?.full_name ?? "?")[0]} />
      <CareerTabs current="Plan" />
      <div className="page-pad stack stack--lg" style={{ paddingBottom: 0, "--section": "#0B7A66" } as React.CSSProperties}>
        {goalsRes.error ? <p className="err" role="alert">Your goals didn’t load. Pull down to try again.</p>
          : next ? <NextStepCard goalId={next.goal.id} stepId={next.step.id} title={next.step.title} goal={next.goal.title} due={next.step.target_date ? dueLabel(next.step.target_date.slice(0, 10), today) : "Any time"} />
          : (
            <div className="hero hero--career">
              <div><strong>{active.length ? "Add your next step" : "Start with one goal"}</strong><p>{active.length ? "Your goals have no open steps." : "Pick something you want to be true a year from now."}</p></div>
              <Link className="btn2" href={active.length ? `/career/goals/${active[0].id}` : "/career/goals/new"}>{active.length ? "Open goal" : "Add a goal"}</Link>
            </div>
          )}

<div className="cols"><div className="col">
        {overdue.length > 0 && (
          <div className="ios-list" style={{ margin: 0 }}>
            <Cell href="/career/20" title={`Catch up with ${overdue[0].p.name}`} subtitle={`${last.has(overdue[0].p.id) ? "It’s been a while" : "No conversation logged yet"}${overdue.length > 1 ? `. ${overdue.length - 1} more waiting` : ""}`} />
          </div>
        )}

        {reminders.length > 0 && (
          <section className="stack">
            <div className="row-between"><h2 className="sec-title">Work reminders</h2><Link className="text-btn" href="/home/tasks">All tasks</Link></div>
            <div className="ios-list" style={{ margin: 0 }}>
              {reminders.map((r) => <Cell key={r.id} href="/home/tasks" title={r.title} subtitle={new Date(r.due_at).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz })} />)}
            </div>
          </section>
        )}

        {!yearRes.data?.done && (
          <div className="ios-list" style={{ margin: 0 }}>
            <Cell href="/career/plan" title={`Plan ${year}`} subtitle="Look back, choose up to three goals, set first steps" trailing={<span className="text-btn" aria-hidden>{yearRes.data ? "Continue" : "Start"}</span>} />
          </div>
        )}

        <section className="stack">
          <div className="row-between"><h2 className="sec-title">Goals</h2><Link className="text-btn" href="/career/goals/new">Add</Link></div>
          {active.length > 0 && (
            <div className="ios-list" style={{ margin: 0 }}>
              {active.map((g) => {
                const mine = steps.filter((s) => s.goal_id === g.id), done = mine.filter((s) => s.completed).length, st = goalStatus(mine, today);
                return (
                  <Link key={g.id} href={`/career/goals/${g.id}`} className="ios-cell" style={{ color: "inherit" }}>
                    <span className="ios-cell-body">
                      <span className="ios-cell-title" style={{ fontWeight: 600 }}>{g.title}</span>
                      <span className="ios-cell-sub" style={st.late ? { color: "var(--danger)" } : undefined}>{st.text}</span>
                      {mine.length > 0 && <span className="meter" style={{ display: "block", margin: "8px 0 6px" }}><i style={{ width: `${(done / mine.length) * 100}%` }} /></span>}
                      <span className="ios-cell-sub">{[mine.length ? `${done} of ${mine.length} steps done` : "", g.target_date ? `by ${month(g.target_date)}` : ""].filter(Boolean).join(", ")}</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
          {goals.length > active.length && <Link className="text-btn text-btn--start" href="/career/goals">Finished and paused goals</Link>}
        </section>

</div><div className="col">
        <section className="stack">
          <h2 className="sec-title">Your 70/20/10</h2>
          <div className="ios-list stack" style={{ margin: 0, padding: 16 }}>
            {bal.total ? bal.rows.map((r) => (
              <div key={r.kind}>
                <div className="row-between"><b>{r.label}</b><span className="ios-subhead">{r.pct}% <span style={{ color: "var(--ios-label-2)" }}>aim for {r.kind}%</span></span></div>
                <div className="meter" style={{ marginTop: 6 }}><i style={{ width: `${r.pct}%` }} /><u style={{ left: `${r.kind}%` }} /></div>
              </div>
            )) : <p className="ios-subhead">Finish a step or log a conversation and your balance shows up here.</p>}
            {bal.total > 0 && <p className="ios-footnote" style={{ color: "var(--ios-label-2)" }}>From {bal.total} {bal.total === 1 ? "thing" : "things"} you logged in the last 90 days. The dark mark is the goal.</p>}
          </div>
        </section>
<div className="bleed bleed--join">
      <Group header="More">
        {yearRes.data?.done && <Cell lead={<IconBadge color="var(--ios-career)"><Icons.ChecklistIcon /></IconBadge>} title={`Your ${year} plan`} href="/career/plan" />}
        <Cell lead={<IconBadge color="var(--ios-orange)"><Icons.BookIcon /></IconBadge>} title="Learning" subtitle="Courses and reading" href="/career/10" />
        <Cell lead={<IconBadge color="var(--ios-orange)"><Icons.ChecklistIcon /></IconBadge>} title="Certifications" subtitle="Study guides and practice" href="/career/certifications" />
        <Cell lead={<IconBadge color="var(--ios-career)"><Icons.ChartIcon /></IconBadge>} title="Timeline" href="/career/timeline" />
        <Cell lead={<IconBadge color="var(--ios-morris)"><Icons.PersonIcon /></IconBadge>} title="Profile and assessment" href="/career/profile" />
        <Cell lead={<IconBadge color="#8E8E93"><Icons.GearIcon /></IconBadge>} title="Career settings" href="/career/settings" />
      </Group>
</div>
</div></div>
      </div>
      <div style={{ height: 24 }} />
    </div>
  );
}
