"use server";

import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { requireFinanceAccess } from "@/lib/finance/access";
import { afterPaid, EVERY_LABEL, type SavedBill } from "@/lib/finance/bills";

/* eslint-disable @typescript-eslint/no-explicit-any */

const KINDS = ["bill", "subscription", "paycheck", "skip"];
const table = () => (createServiceClient() as any).schema("finance").from("bills");
const done = () => { for (const p of ["/finance/dashboard/bills", "/finance/dashboard"]) revalidatePath(p); };
const FAILED = "That didn’t save. Try again.";

export async function saveBill(b: Omit<SavedBill, "id"> & { id?: string }): Promise<{ error?: string }> {
  const { user } = await requireFinanceAccess();
  const name = String(b.name ?? "").trim().slice(0, 80), amount = Math.round(Number(b.amount) * 100) / 100;
  if (!name) return { error: "Give it a name." };
  if (!KINDS.includes(b.kind) || !(b.every in EVERY_LABEL)) return { error: "Pick how often it comes." };
  if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000 || (b.kind !== "skip" && amount === 0)) return { error: "Enter an amount above zero." };
  if (!/^\d{4}-\d\d-\d\d$/.test(b.next_due) || Number.isNaN(Date.parse(b.next_due))) return { error: "Pick the next date." };
  const row = { name, amount, every: b.every, next_due: b.next_due, kind: b.kind, autopay: !!b.autopay, on_card: !!b.on_card, match_key: b.match_key ? String(b.match_key).slice(0, 120) : null, updated_at: new Date().toISOString() };
  if (b.id) {
    const { data, error } = await table().update(row).eq("id", b.id).eq("user_id", user.id).select("id");
    if (error) return { error: FAILED };
    if (data?.length) { done(); return {}; }
  }
  // New, or being put back after "Undo". One row stands for each merchant.
  if (row.match_key) await table().delete().eq("user_id", user.id).eq("match_key", row.match_key);
  const { error } = await table().insert({ ...row, user_id: user.id });
  if (error) return { error: FAILED };
  done();
  return {};
}

/** Moves a bill to its next date. `date` is the one on screen, so a double tap can't skip a month. */
export async function markPaid(id: string, date: string): Promise<{ error?: string }> {
  const { user } = await requireFinanceAccess();
  const { data } = await table().select("next_due, every").eq("id", id).eq("user_id", user.id).maybeSingle(); // scoping-ok: user-scoped read
  if (!data) return { error: "That bill is no longer on your list." };
  if (String(data.next_due).slice(0, 10) !== date) { done(); return {}; }
  const q = data.every === "once" ? table().delete() : table().update({ next_due: afterPaid({ next_due: date, every: data.every }), updated_at: new Date().toISOString() });
  const { error } = await q.eq("id", id).eq("user_id", user.id);
  if (error) return { error: FAILED };
  done();
  return {};
}

export async function removeBill(id: string): Promise<{ error?: string }> {
  const { user } = await requireFinanceAccess();
  const { error } = await table().delete().eq("id", id).eq("user_id", user.id);
  if (error) return { error: FAILED };
  done();
  return {};
}
