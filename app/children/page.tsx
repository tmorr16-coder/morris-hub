export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import Link from "next/link";
import { IOSScreen, LargeTitle, TabBar } from "@/components/ios";
import { listChildrenForParent } from "./_lib/children";

const TIER_LABEL: Record<string, string> = {
  elementary: "Elementary",
  teen: "Teen",
  college: "College",
};

function fmtDate(iso: string): string {
  return new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export default async function ChildrenPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const service = createServiceClient() as any;

  // Children of every circle this parent belongs to — their own, and the
  // ones the other parent added. A child used to appear only for whichever
  // parent created the profile.
  const cards = await listChildrenForParent(user.id, new Date());

  if (cards.length > 0) {
    return (
      <IOSScreen>
        <LargeTitle title="Students" />
        <div className="page-pad stack stack--lg">
          {cards.map((c) => (
            <section key={c.childId} className="plain-card" style={{ padding: 16 }}>
              <div className="row-between"><span><h2 className="sec-title">{c.name}</h2><span className="muted">{[TIER_LABEL[c.ageTier], c.age !== null ? `age ${c.age}` : ""].filter(Boolean).join(", ")}</span></span><Link className="btn2 btn2--sm" href={`/children/${c.childId}`} aria-label={`Open ${c.name}`}>Open</Link></div>
              {(c.attentionItem || c.todaysScheduleItem || c.upcomingDeadline) && (
                <div className="stack" style={{ gap: 6, marginTop: 12 }}>
                  {c.attentionItem && <p style={{ color: "var(--danger)" }}>{c.attentionItem}</p>}
                  {c.todaysScheduleItem && <p>Today: {c.todaysScheduleItem}</p>}
                  {c.upcomingDeadline && <p>Due {fmtDate(c.upcomingDeadline.dueDate)}: {c.upcomingDeadline.title}</p>}
                </div>
              )}
            </section>
          ))}
          <Link className="btn2" href="/home/settings/family">Add a child</Link>
        </div>
        <TabBar current="more" currentUserId={user.id} sourceApp="children" />
      </IOSScreen>
    );
  }

  const { data: selfAsChild } = await service.schema("hub").from("family_members")
    .select("id")
    .eq("member_user_id", user.id)
    .eq("role", "child")
    .maybeSingle();

  if (selfAsChild) {
    redirect(`/children/${selfAsChild.id}`);
  }

  return (
    <IOSScreen>
      <LargeTitle title="Students" />
      <div className="page-pad stack">
        <p>Add your children to see their schoolwork, activities and what’s due. Younger ones don’t need a login.</p>
        <Link className="btn2 btn2--primary" href="/home/settings/family">Add a child</Link>
      </div>
      <TabBar current="more" currentUserId={user.id} sourceApp="children" />
    </IOSScreen>
  );
}
