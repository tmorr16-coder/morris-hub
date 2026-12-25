import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import { bankStatuses, type StatusAccount, type StatusItem } from "@/lib/finance/bank-status";
import SyncNow from "./SyncNow";

/** When the banks were last read, which are behind, and a button to read them now. */
export async function SyncBar() {
  const user = await getCurrentUser();
  if (!user) return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = (createServiceClient() as any).schema("finance");
  const { data } = await db.from("plaid_items").select("id, institution_name, last_synced_at, last_error").eq("user_id", user.id); // scoping-ok: user-scoped read
  const items = (data ?? []) as (StatusItem & { last_synced_at: string | null })[];
  if (!items.length) return null;
  const { data: rows } = await db.from("accounts").select("item_id, official_name, balance_as_of, is_hidden").in("item_id", items.map((i) => i.id)).is("deleted_at", null);
  const last = items.map((i) => i.last_synced_at).filter(Boolean).sort().at(-1) ?? null;
  return <SyncNow last={last} behind={bankStatuses(items, (rows ?? []) as StatusAccount[]).filter((b) => b.behind)} />;
}
