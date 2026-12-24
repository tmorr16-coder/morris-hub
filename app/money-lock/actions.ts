"use server";

import { revalidatePath } from "next/cache";
import { extend, lockNow, unlock, writePin } from "@/lib/finance/pin";
import { pinProblem } from "@/lib/finance/pin-core";

type Result = { ok?: true; error?: string; waitUntil?: string };
const oops = (): Result => ({ error: "The PIN couldn’t be checked right now. Try again in a moment." });
const digits = (v: unknown) => (typeof v === "string" && /^\d{0,6}$/.test(v) ? v : "");

export async function unlockMoney(pin: string): Promise<Result> {
  return unlock(digits(pin)).catch(oops);
}
export async function keepMoneyOpen(): Promise<{ left: number | null }> {
  return extend().catch(() => ({ left: null }));
}
export async function lockMoney(): Promise<void> {
  await lockNow();
  revalidatePath("/", "layout");
}
export async function saveMoneyPin(next: string, current: string | null, forgot = false): Promise<Result> {
  const bad = pinProblem(digits(next));
  if (bad) return { error: bad };
  const r = await writePin(next, current === null ? null : digits(current), forgot === true).catch(oops);
  if (r.ok) revalidatePath("/finance", "layout");
  return r;
}
export async function removeMoneyPin(current: string): Promise<Result> {
  const r = await writePin(null, digits(current)).catch(oops);
  if (r.ok) revalidatePath("/finance", "layout");
  return r;
}
