import "server-only";
import type { InsightTx } from "./insights";

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface LoadedAccount { id: string; name: string; mask: string | null; is_hidden: boolean; type: string | null; subtype: string | null; current_balance: number | null }

const PAGE = 1000;

/**
 * A person's visible bank accounts and what went through them since `from`,
 * oldest first. The database hands back at most 1,000 rows a time, so a busy
 * year has to be read in pages; asking once quietly dropped the newest months.
 */
export async function loadMoney(svc: any, userId: string, from: string): Promise<{ accounts: LoadedAccount[]; txns: InsightTx[] }> {
  const db = svc.schema("finance");
  const { data: items } = await db.from("plaid_items").select("id").eq("user_id", userId);
  const itemIds = ((items ?? []) as { id: string }[]).map((r) => r.id);
  if (!itemIds.length) return { accounts: [], txns: [] };
  const { data: rows } = await db.from("accounts").select("id, name, mask, is_hidden, type, subtype, current_balance").in("item_id", itemIds).is("deleted_at", null);
  const accounts = ((rows ?? []) as LoadedAccount[]).filter((a) => !a.is_hidden);
  if (!accounts.length) return { accounts, txns: [] };
  const txns: InsightTx[] = [];
  for (let page = 0; page < 20; page++) {
    const { data } = await db.from("transactions")
      .select("id, account_id, date, amount, merchant_name, name, pending, personal_finance_category, category")
      .in("account_id", accounts.map((a) => a.id)).gte("date", from)
      .order("date", { ascending: true }).order("id", { ascending: true })
      .range(page * PAGE, (page + 1) * PAGE - 1);
    txns.push(...((data ?? []) as InsightTx[]));
    if ((data?.length ?? 0) < PAGE) break;
  }
  return { accounts, txns };
}

/** Checking only: savings are not for spending. An account the bank didn't label counts unless it is plainly savings. */
export const isChecking = (a: { type: string | null; subtype?: string | null; name: string }) =>
  a.type === "depository" && (a.subtype ? a.subtype === "checking" : !/sav|money market|\bcd\b/i.test(a.name));

/** Bills and paychecks entered by hand. Empty, not an error, if the table isn't there yet. */
export async function loadBills(svc: any, userId: string): Promise<import("./bills").SavedBill[]> {
  const { data } = await svc.schema("finance").from("bills").select("id, name, amount, every, next_due, kind, autopay, on_card, match_key").eq("user_id", userId).order("next_due"); // scoping-ok: user-scoped read
  return ((data ?? []) as any[]).map((b) => ({ ...b, amount: Number(b.amount), next_due: String(b.next_due).slice(0, 10) }));
}
