import { redirect } from "next/navigation";
import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import { offeredVersions } from "@/lib/bible-api";
import { LargeTitle } from "@/components/ios";
import { fromKey, type Passage } from "@/lib/scripture";
import { BibleTabs } from "../_components/BibleTabs";
import SearchAndAsk from "./_components/SearchAndAsk";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string; p?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createServiceClient() as any;
  const { data: prefs } = await db
    .schema("bible")
    .from("user_preferences")
    .select("preferred_bible_id")
    .eq("user_id", user.id)
    .maybeSingle();
  const preferredBibleId = prefs?.preferred_bible_id ?? "de4e12af7f28f599-02";

  const { tab, q, p } = await searchParams;
  const initialTab = tab === "ask" ? "ask" : "search";
  // Passages sent over from a sermon to study together.
  const passages = (typeof p === "string" ? p.split(",") : []).map(fromKey).filter((x): x is Passage => !!x).slice(0, 12);

  return (
    <div className="ios-scroll">
      <LargeTitle title="Bible" />
      <BibleTabs current="Research" />
      <SearchAndAsk
        versions={offeredVersions()}
        defaultBibleId={preferredBibleId}
        initialTab={initialTab}
        initialQuery={typeof q === "string" ? q.slice(0, 200) : ""}
        passages={passages}
        firstName={user.user_metadata?.full_name?.split(" ")[0] ?? ""}
      />
    </div>
  );
}
