import { createAdminClient } from "@/lib/supabase/admin";
import { groupsForExercise, type MuscleGroup } from "./build-plan";

/** Muscles worked today or in the two days before, from logged sessions. */
export async function getRecentMuscles(userId: string, today: string): Promise<MuscleGroup[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createAdminClient() as any;
  const from = new Date(new Date(`${today}T12:00:00Z`).getTime() - 2 * 86_400_000).toISOString().slice(0, 10);
  const { data: sessions } = await db.from("workout_sessions").select("id").eq("user_id", userId).gte("date", from).limit(20);
  const ids = ((sessions ?? []) as { id: string }[]).map((s) => s.id);
  if (!ids.length) return [];
  const { data } = await db.from("exercises").select("name").eq("user_id", userId).in("session_id", ids).limit(200);
  return [...new Set(((data ?? []) as { name: string }[]).flatMap((e) => groupsForExercise(e.name)))];
}
