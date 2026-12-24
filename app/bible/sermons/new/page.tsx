export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import { getUserTimezone } from "@/lib/timezone";
import { fromKey } from "@/lib/scripture";
import SermonEditor from "../_components/SermonEditor";

export default async function NewSermonPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/");
  const { p } = await searchParams;
  const passages = (typeof p === "string" ? p.split(",") : []).filter((k) => fromKey(k)).slice(0, 60);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: getUserTimezone(user.user_metadata) }).format(new Date());

  // Most sermons are heard in the same place from the same person.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createServiceClient() as any;
  const { data } = await db.schema("bible").from("sermons").select("speaker, church")
    .eq("user_id", user.id) // scoping-ok: user-scoped read
    .order("preached_on", { ascending: false }).limit(1).maybeSingle();

  return (
    <SermonEditor
      key={passages.join(",")} id={null} startEditing
      initial={{ title: "", speaker: data?.speaker ?? "", church: data?.church ?? "", preached_on: today, passages, notes: "", action: "", link: "" }}
    />
  );
}
