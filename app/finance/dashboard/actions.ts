"use server";

import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { requireFinanceAccess } from "@/lib/finance/access";
import { syncItem } from "@/lib/finance/sync";
import { plainSyncProblem } from "@/lib/finance/simplefin";

// SimpleFIN allows about 24 reads a day per connection, and the daily sync uses one.
const MANUAL_PER_DAY = 20;

export interface SyncOutcome { ok: boolean; synced?: number; error?: string; problems?: string[] }

/** Reads every connection now. Owner's connections only. */
export async function syncAll(): Promise<SyncOutcome> {
  const { user } = await requireFinanceAccess();

  const service = createServiceClient();
  const { data: items, error } = await service
    .schema("finance")
    .from("plaid_items")
    .select("id")
    .eq("user_id", user.id)
    .in("status", ["active", "error"]);

  if (error) return { ok: false, error: "The sync couldn’t start. Try again." };
  if (!items || items.length === 0) return { ok: false, error: "There’s no bank connected yet." };

  const { count } = await service.schema("finance").from("audit_log").select("id", { count: "exact", head: true })
    .eq("user_id", user.id).eq("action", "simplefin_sync").gte("created_at", new Date(Date.now() - 86_400_000).toISOString());
  if ((count ?? 0) >= MANUAL_PER_DAY * items.length) return { ok: false, error: "That’s the most your bank feed allows in a day. It syncs by itself overnight." };

  const results = await Promise.all(items.map((item) => syncItem(item.id)));
  const synced = results.reduce((n, r) => n + r.added + r.modified, 0);
  const problems = [...new Set(results.flatMap((r) => (r.error ? r.error.split(" · ") : [])).map(plainSyncProblem))];

  for (const p of ["/finance/dashboard", "/finance/dashboard/bills", "/finance/dashboard/insights", "/finance/dashboard/settings", "/home"]) revalidatePath(p);
  const worked = results.some((r) => !r.error || r.partial);
  return { ok: worked, synced, problems, ...(worked ? {} : { error: problems[0] ?? "The sync didn’t finish. Try again." }) };
}
