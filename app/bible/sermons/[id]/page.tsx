export const dynamic = "force-dynamic";

import { notFound, redirect } from "next/navigation";
import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import SermonEditor from "../_components/SermonEditor";

export default async function SermonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createServiceClient() as any;
  const { data } = await db.schema("bible").from("sermons")
    .select("title, speaker, church, preached_on, passages, notes, action, link")
    .eq("id", id).eq("user_id", user.id) // scoping-ok: user-scoped read
    .maybeSingle();
  if (!data) notFound();
  return <SermonEditor key={id} id={id} initial={data} />;
}
