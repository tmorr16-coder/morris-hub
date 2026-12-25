import { redirect } from "next/navigation";
import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import { LargeTitle, Group, Cell, IconBadge, HeatStrip, Icons } from "@/components/ios";
import ResumeReadingButton from "./_components/ResumeReadingButton";
import { BibleTabs } from "../_components/BibleTabs";
import { ScriptureFinder } from "@/components/scripture/ScriptureFinder";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/");

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createServiceClient() as any;

  // Circles I belong to (whose family-scoped challenges I should see), plus my own.
  // Mirrors the scoping in app/bible/challenges/page.tsx so this strip can't leak
  // another circle's challenges via the RLS-bypassing service client.
  const { data: circleRows } = await db.schema("hub").from("family_members")
    .select("user_id").eq("member_user_id", user.id);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const circleOwnerIds = [user.id, ...((circleRows ?? []) as any[]).map((r) => r.user_id as string)];

  const [plansRes, completionsRes, notesRes, platformChallengesRes, familyChallengesRes] = await Promise.all([
    db.schema("bible").from("user_plans").select("*, plan:reading_plans(*)").eq("user_id", user.id).order("started_at", { ascending: false }).limit(3),
    db.schema("bible").from("reading_completions").select("completed_at").eq("user_id", user.id).order("completed_at", { ascending: false }).limit(60),
    db.schema("bible").from("notes").select("id, reference, content, created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(5),
    db.schema("bible").from("challenges").select("*, plan:reading_plans(title)").eq("is_active", true).eq("visibility", "platform").order("created_at", { ascending: false }).limit(3),
    db.schema("bible").from("challenges").select("*, plan:reading_plans(title)").eq("is_active", true).eq("visibility", "family").in("circle_owner_id", circleOwnerIds).order("created_at", { ascending: false }).limit(3),
  ]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const userPlans = (plansRes.data ?? []) as any[];
  const streak = computeStreak(completionsRes.data ?? []);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const completedDays = new Set(((completionsRes.data ?? []) as any[]).map((c) => c.completed_at.slice(0, 10)));
  const heatBase = new Date().getTime();
  const heatDays = Array.from({ length: 70 }, (_, i) => ({
    level: completedDays.has(new Date(heatBase - (69 - i) * 86_400_000).toISOString().slice(0, 10)) ? 1 : 0,
  }));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recentNotes = (notesRes.data ?? []) as any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const challenges = [...(platformChallengesRes.data ?? []), ...(familyChallengesRes.data ?? [])].slice(0, 3) as any[];

  const firstName = (user.user_metadata?.full_name ?? user.email ?? "friend").split(" ")[0];

  return (
    <div className="ios-scroll">
      <LargeTitle title="Bible" avatarInitial={firstName[0]?.toUpperCase()} />
      <BibleTabs current="Read" />

      {/* First, because a sermon starts with a passage. */}
<div className="cols"><div className="col">
      <div className="page-pad" style={{ paddingBottom: 0 }}><ScriptureFinder /></div>

      {/* Quick access to reading — first thing in the module. */}
      <Group header="Keep reading">
        <ResumeReadingButton />
        <Cell lead={<IconBadge color="var(--ios-tint)"><Icons.BookIcon /></IconBadge>} title="Continue where I left off" href="/bible/read" />
        <Cell lead={<IconBadge color="var(--ios-bible)"><Icons.BookIcon /></IconBadge>} title="Today’s proverb" subtitle={`Proverbs ${new Date().getDate()}`} href={`/bible/read/PRO/${new Date().getDate()}`} />
      </Group>

      {/* Streak hero — number + 10-week heatmap */}
      <div className="ios-list" style={{ margin: "8px 16px 0", padding: "16px 0 8px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 16px" }}>
          <div>
            <div className="ios-footnote" style={{ color: "var(--ios-label-2)", }}>Reading streak</div>
            <div className="ios-num" style={{ fontSize: 34, fontWeight: 700, lineHeight: 1.05, marginTop: 2, color: "var(--ios-orange)" }}>{streak} {streak === 1 ? "day" : "days"}</div>
          </div>
          <Icons.SparkleIcon aria-hidden style={{ width: 30, height: 30, color: "var(--ios-orange)" }} />
        </div>
        <HeatStrip days={heatDays} color="var(--ios-orange)" weeks={10} />
      </div>

</div><div className="col">
      {userPlans.length > 0 ? (
        <Group header="Your plans">
          {userPlans.map((p) => (
            <Cell
              key={p.id}
              lead={<IconBadge color="var(--ios-green)"><Icons.ChecklistIcon /></IconBadge>}
              title={p.plan?.title ?? "Reading plan"}
              subtitle={p.plan?.duration_days ? `${p.plan.duration_days} days` : undefined}
              href={`/bible/plans/${p.plan_id}`}
            />
          ))}
        </Group>
      ) : (
        <Group header="Plans" footer="A plan keeps a daily rhythm to your reading.">
          <Cell lead={<IconBadge color="var(--ios-green)"><Icons.PlusIcon /></IconBadge>} title="Start a reading plan" href="/bible/plans" />
        </Group>
      )}

      {challenges.length > 0 && (
        <Group header="Challenges">
          {challenges.map((c) => (
            <Cell key={c.id} lead={<IconBadge color="var(--ios-orange)"><Icons.SparkleIcon /></IconBadge>} title={c.title} subtitle={c.plan?.title} href="/bible/challenges" />
          ))}
        </Group>
      )}

      {recentNotes.length > 0 && (
        <Group header="Recent notes">
          {recentNotes.slice(0, 4).map((n) => (
            <Cell key={n.id} lead={<IconBadge color="#5E5CE6"><Icons.ComposeIcon /></IconBadge>} title={n.reference || "Note"} subtitle={n.content} href="/bible/notes" />
          ))}
        </Group>
      )}

      <Group header="More">
        <Cell lead={<IconBadge color="#8E8E93"><Icons.GearIcon /></IconBadge>} title="Bible settings" subtitle="Translation, text size and voice" href="/bible/settings" />
      </Group>

</div></div>
      <div style={{ height: 12 }} />
    </div>
  );
}

function computeStreak(completions: { completed_at: string }[]): number {
  if (!completions.length) return 0;
  const days = [...new Set(completions.map((c) => c.completed_at.slice(0, 10)))].sort().reverse();
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  if (days[0] !== today && days[0] !== yesterday) return 0;
  let streak = 1;
  for (let i = 1; i < days.length; i++) {
    const diff = (new Date(days[i - 1]).getTime() - new Date(days[i]).getTime()) / 86_400_000;
    if (Math.round(diff) === 1) streak++;
    else break;
  }
  return streak;
}

