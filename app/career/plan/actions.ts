"use server";

import { revalidatePath } from "next/cache";
import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import type { YearPlan } from "@/lib/year-plan";

const UUID = /^[0-9a-f-]{36}$/i;

/** Saves the year's answers. Finishing also makes the chosen goals active and pauses the other open ones. */
export async function saveYearPlan(p: YearPlan): Promise<{ error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in again first." };
  if (!Number.isInteger(p.year) || p.year < 2020 || p.year > 2100) return { error: "That year isn’t right." };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = (createServiceClient() as any).schema("career");
  const focus = [...new Set((p.focus ?? []).filter((x) => UUID.test(x)))].slice(0, 20);
  const { error } = await db.from("year_plans").upsert({ user_id: user.id, year: p.year, proud: String(p.proud ?? "").slice(0, 4000), stop: String(p.stop ?? "").slice(0, 4000), focus, done: !!p.done, updated_at: new Date().toISOString() }, { onConflict: "user_id,year" });
  if (error) return { error: "That didn’t save. Try again." };
  if (p.done) {
    const { data } = await db.from("career_goals").select("id, status").eq("user_id", user.id).in("status", ["active", "paused"]); // scoping-ok: user-scoped read
    const open = (data ?? []) as { id: string; status: string }[];
    const now = new Date().toISOString();
    const on = open.filter((g) => g.status !== "active" && focus.includes(g.id)).map((g) => g.id), off = open.filter((g) => g.status === "active" && !focus.includes(g.id)).map((g) => g.id);
    const res = await Promise.all([
      on.length ? db.from("career_goals").update({ status: "active", updated_at: now }).in("id", on).eq("user_id", user.id) : { error: null },
      off.length ? db.from("career_goals").update({ status: "paused", updated_at: now }).in("id", off).eq("user_id", user.id) : { error: null },
    ]);
    if (res.some((r) => r.error)) return { error: "Your answers are saved, but the goals didn’t update. Try again." };
  }
  revalidatePath("/career"); revalidatePath("/career/goals"); revalidatePath("/career/plan");
  return {};
}
