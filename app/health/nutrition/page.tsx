export const dynamic = "force-dynamic";

import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/supabase/server";
import { getCurrentUserId } from "@/lib/health/auth";
import { getUserTimezone } from "@/lib/timezone";
import NutritionClient, { type Meal } from "./_components/NutritionClient";
import { LargeTitle } from "@/components/ios";

const COLS = "id, meal_type, name, calories_est, protein_g, carbs_g, fat_g, notes, is_favorite";

export default async function NutritionPage() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createAdminClient() as any;
  const [userId, user] = await Promise.all([getCurrentUserId(), getCurrentUser()]);
  // The person's day, not the server's: after 7 PM those are different dates.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: getUserTimezone(user?.user_metadata) }).format(new Date());

  const [{ data: todayMeals, error }, { data: favMeals }] = await Promise.all([
    db.from("meals").select(COLS).eq("user_id", userId).eq("date", today).order("created_at", { ascending: true }),
    db.from("meals").select(COLS).eq("user_id", userId).eq("is_favorite", true).order("name", { ascending: true }).limit(60),
  ]);
  const goal = Number((user?.user_metadata as { calorie_goal?: number } | undefined)?.calorie_goal) || null;

  return (
    <div className="ios-scroll">
      <LargeTitle title="Food" />
      <NutritionClient key={today} date={today} meals={(todayMeals ?? []) as Meal[]} favorites={(favMeals ?? []) as Meal[]} savedGoal={goal} failed={!!error} />
    </div>
  );
}
