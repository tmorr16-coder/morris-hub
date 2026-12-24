import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import { isAdvice, plainSyncProblem } from "@/lib/finance/simplefin";
import SyncNow from "./SyncNow";

/** When the banks were last read, what's wrong if anything, and a button to read them now. */
export async function SyncBar() {
  const user = await getCurrentUser();
  if (!user) return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createServiceClient() as any;
  const { data } = await db.schema("finance").from("plaid_items").select("id, institution_name, status, last_synced_at, last_error").eq("user_id", user.id); // scoping-ok: user-scoped read
  const items = (data ?? []) as { id: string; institution_name: string | null; status: string; last_synced_at: string | null; last_error: string | null }[];
  if (!items.length) return null;
  const last = items.map((i) => i.last_synced_at).filter(Boolean).sort().at(-1) ?? null;
  const problems = [...new Set(items.flatMap((i) => (i.last_error ? i.last_error.split(" · ") : [])
    .filter((m) => !isAdvice(m))
    .map((m) => /status 40[13]/.test(m) && i.institution_name ? `${i.institution_name}: ${plainSyncProblem(m)}` : plainSyncProblem(m))))];
  return <SyncNow last={last} problems={problems} />;
}
