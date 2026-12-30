"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserId } from "@/lib/health/auth";
import { revalidatePath } from "next/cache";
import { EXERCISE_LIBRARY } from "./exercise-library";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = any;

interface SessionExercise {
  name: string;
  muscles: string[];
}

export async function createWorkoutSession(
  customExercises?: SessionExercise[]
): Promise<{
  sessionId: string;
  exerciseIds: string[];
  error?: string;
}> {
  const db: AnyClient = createAdminClient();
  const userId = await getCurrentUserId();

  const exList: SessionExercise[] = customExercises
    ?? EXERCISE_LIBRARY.map((ex) => ({ name: ex.name, muscles: ex.muscles }));

  const type = customExercises ? "Custom Workout" : "Lower Body Power";

  const { data: session, error: sessionErr } = await db
    .from("workout_sessions")
    .insert({ user_id: userId, date: new Date().toLocaleDateString("sv"), type })
    .select("id")
    .single();

  if (sessionErr || !session) {
    return { sessionId: "", exerciseIds: [], error: sessionErr?.message ?? "Failed to create session" };
  }

  const inserts = exList.map((ex, i) => ({
    session_id: session.id,
    user_id: userId,
    name: ex.name,
    order_index: i,
    muscles: ex.muscles,
  }));

  const { data: exercises, error: exErr } = await db
    .from("exercises")
    .insert(inserts)
    .select("id, name");

  if (exErr || !exercises) {
    return { sessionId: session.id, exerciseIds: [], error: exErr?.message ?? "Failed to create exercises" };
  }

  const exerciseIds = exList.map(
    (ex) => (exercises as { id: string; name: string }[]).find((e) => e.name === ex.name)?.id ?? ""
  );

  return { sessionId: session.id, exerciseIds };
}

export async function saveSet(data: {
  exerciseId: string;
  setNumber: number;
  reps: number;
  weight: number;
  rpe: number;
}): Promise<{ error?: string }> {
  const db: AnyClient = createAdminClient();
  const userId = await getCurrentUserId();

  const { error } = await db.from("sets").insert({
    exercise_id: data.exerciseId,
    user_id: userId,
    set_number: data.setNumber,
    reps_actual: data.reps,
    weight_actual: data.weight,
    rpe: data.rpe,
  });

  if (error) return { error: error.message };
  return {};
}

export async function updateSet(data: {
  exerciseId: string;
  setNumber: number;
  reps: number;
  weight: number;
  rpe: number;
}): Promise<{ error?: string }> {
  const db: AnyClient = createAdminClient();
  const userId = await getCurrentUserId();

  const { error } = await db.from("sets")
    .update({ reps_actual: data.reps, weight_actual: data.weight, rpe: data.rpe })
    .eq("exercise_id", data.exerciseId)
    .eq("set_number", data.setNumber)
    .eq("user_id", userId);

  if (error) return { error: error.message };
  return {};
}

export async function finishSession(
  sessionId: string,
  durationMin: number
): Promise<{ error?: string }> {
  const db: AnyClient = createAdminClient();
  const userId = await getCurrentUserId();

  const { data, error } = await db
    .from("workout_sessions")
    .update({ duration_min: durationMin })
    .eq("id", sessionId)
    .eq("user_id", userId)
    .select("id").maybeSingle();

  if (error || !data) return { error: error?.message ?? "Workout session not found." };

  revalidatePath("/health");
  return {};
}

/** Reconcile the device's complete log before finishing, including sets that
 * could not sync while the phone was offline. Retrying updates existing rows. */
export async function syncWorkoutSets(sessionId: string, logs: {
  exerciseId: string; setNumber: number; reps: number; weight: number; rpe: number;
}[]): Promise<{ error?: string }> {
  if (logs.length > 1000 || logs.some((s) => !s.exerciseId || !Number.isInteger(s.setNumber) || s.setNumber < 1 ||
      !Number.isFinite(s.reps) || s.reps < 0 || !Number.isFinite(s.weight) || s.weight < 0 || !Number.isFinite(s.rpe) || s.rpe < 0 || s.rpe > 10))
    return { error: "Invalid workout log." };
  if (!logs.length) return {};
  const db: AnyClient = createAdminClient();
  const userId = await getCurrentUserId();
  const { data: owned, error: ownershipError } = await db.from("exercises").select("id")
    .eq("session_id", sessionId).eq("user_id", userId);
  if (ownershipError) return { error: ownershipError.message };
  const ids = new Set((owned ?? []).map((e: { id: string }) => e.id));
  if (logs.some((s) => !ids.has(s.exerciseId))) return { error: "Workout exercises could not be verified." };
  const { data: existing, error: readError } = await db.from("sets").select("id, exercise_id, set_number")
    .eq("user_id", userId).in("exercise_id", [...ids]);
  if (readError) return { error: readError.message };
  for (const log of logs) {
    const row = (existing ?? []).find((s: { exercise_id: string; set_number: number }) => s.exercise_id === log.exerciseId && s.set_number === log.setNumber);
    const values = { reps_actual: log.reps, weight_actual: log.weight, rpe: log.rpe };
    const result = row
      ? await db.from("sets").update(values).eq("id", row.id).eq("user_id", userId)
      : await db.from("sets").insert({ ...values, user_id: userId, exercise_id: log.exerciseId, set_number: log.setNumber });
    if (result.error) return { error: result.error.message };
  }
  return {};
}

export async function ownsActiveWorkout(sessionId: string): Promise<boolean> {
  const db: AnyClient = createAdminClient();
  const userId = await getCurrentUserId();
  const { data, error } = await db.from("workout_sessions").select("id")
    .eq("id", sessionId).eq("user_id", userId).is("duration_min", null).maybeSingle();
  return !error && !!data;
}

export interface CardioBlock {
  type: string;
  durationMin: number;
  distanceMiles?: number;
  paceMinPerMile?: number;  // e.g. 9.5 = 9:30/mile
  hrAvg?: number;           // average BPM
}

// hrZone / hrZoneLabel / formatPace moved to ./_lib/cardio-utils.ts
// (cannot export sync functions from "use server" files in Next.js)

export async function deleteSession(
  sessionId: string
): Promise<{ error?: string }> {
  if (!sessionId) return {};
  const db: AnyClient = createAdminClient();
  const userId = await getCurrentUserId();

  // Delete child records first, then the session itself
  const exerciseQuery = await db.from("exercises").select("id").eq("session_id", sessionId).eq("user_id", userId);
  const exerciseIds: string[] = (exerciseQuery.data ?? []).map((e: { id: string }) => e.id);
  if (exerciseIds.length) {
    await db.from("sets").delete().in("exercise_id", exerciseIds);
    await db.from("exercises").delete().in("id", exerciseIds);
  }
  const { error } = await db.from("workout_sessions").delete().eq("id", sessionId).eq("user_id", userId);
  if (error) return { error: error.message };

  revalidatePath("/health");
  return {};
}

export async function scheduleWorkout(data: {
  label: string;
  scheduledDate: string;
  scheduledTime: string;
  /** Null when only the day is set and the exercises are still to be chosen. */
  planEncoded: string | null;
  reminderMin: number;
}): Promise<{ error?: string; id?: string }> {
  const db: AnyClient = createAdminClient();
  const userId = await getCurrentUserId();
  const { data: row, error } = await db
    .from("scheduled_workouts")
    .insert({
      user_id: userId,
      label: data.label || "Workout",
      scheduled_date: data.scheduledDate,
      scheduled_time: data.scheduledTime,
      plan_encoded: data.planEncoded,
      reminder_min: data.reminderMin,
    })
    .select("id")
    .single();
  if (error) return { error: error.message };
  revalidatePath("/health/train");
  return { id: row.id };
}

/**
 * Remove a single exercise (and its logged sets) from an in-progress session.
 * Lets the user drop an exercise mid-workout without ending the session.
 */
export async function removeExercise(exerciseId: string): Promise<{ error?: string }> {
  if (!exerciseId) return {};
  const db: AnyClient = createAdminClient();
  const userId = await getCurrentUserId();

  await db.from("sets").delete().eq("exercise_id", exerciseId).eq("user_id", userId);
  const { error } = await db.from("exercises").delete().eq("id", exerciseId).eq("user_id", userId);
  if (error) return { error: error.message };
  return {};
}

export async function deleteScheduledWorkout(
  id: string
): Promise<{ error?: string }> {
  const db: AnyClient = createAdminClient();
  const userId = await getCurrentUserId();
  const { error } = await db
    .from("scheduled_workouts")
    .delete()
    .eq("id", id)
    .eq("user_id", userId);
  if (error) return { error: error.message };
  revalidatePath("/health/train");
  return {};
}

export async function saveCardioBlocks(
  blocks: CardioBlock[]
): Promise<{ error?: string }> {
  if (!blocks.length) return {};
  const db: AnyClient = createAdminClient();
  const userId = await getCurrentUserId();
  const date = new Date().toLocaleDateString("sv");

  const rows = blocks.map((b) => ({
    user_id: userId,
    date,
    type: b.type,
    duration_min: b.durationMin,
    ...(b.distanceMiles   != null ? { distance_miles: b.distanceMiles }   : {}),
    ...(b.paceMinPerMile  != null ? { pace_min_per_mile: b.paceMinPerMile } : {}),
    ...(b.hrAvg           != null ? { hr_avg: b.hrAvg }                   : {}),
  }));

  const { error } = await db.from("workout_sessions").insert(rows);
  if (error) return { error: error.message };

  revalidatePath("/health");
  return {};
}
