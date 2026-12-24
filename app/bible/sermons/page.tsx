export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import { LargeTitle } from "@/components/ios";
import { BibleTabs } from "../_components/BibleTabs";
import SermonList, { type SermonRow } from "./_components/SermonList";

export default async function SermonsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/");

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createServiceClient() as any;
  const { data, error } = await db.schema("bible").from("sermons")
    .select("id, title, speaker, church, preached_on, passages, notes, action")
    .eq("user_id", user.id) // scoping-ok: user-scoped read
    .order("preached_on", { ascending: false }).order("created_at", { ascending: false }).limit(300);

  return (
    <div className="ios-scroll">
      <LargeTitle title="Bible" />
      <BibleTabs current="Sermons" />
      <div className="page-pad stack">
        <Link className="btn2 btn2--primary" href="/bible/sermons/new">Take sermon notes</Link>
        {error
          ? <p className="ios-subhead" role="alert">Your sermon notes didn’t load. Pull down to try again.</p>
          : <SermonList sermons={(data ?? []) as SermonRow[]} />}
      </div>
    </div>
  );
}
