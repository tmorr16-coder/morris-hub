export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/server";
import { IOSScreen, LargeTitle, TabBar } from "@/components/ios";
import HubChat from "../_components/HubChat";

export default async function AskPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { q } = await searchParams;

  const name = user.user_metadata?.full_name ?? user.user_metadata?.name ?? user.email ?? "there";
  const firstName = name.split(" ")[0];

  return (
    <IOSScreen>
      <LargeTitle
        brand
        title="Ask Morris"
        subtitle="Your AI across your day, family, health, finances & career"
        avatarInitial={(user.user_metadata?.full_name || user.email || "?")[0]?.toUpperCase()}
      />

      <div style={{ padding: "0 16px" }}>
        <HubChat firstName={firstName} initialQuestion={typeof q === "string" ? q.slice(0, 2000) : undefined} />
      </div>

      <div style={{ height: 12 }} />
      <TabBar current="more" currentUserId={user.id} sourceApp="hub" />
    </IOSScreen>
  );
}
