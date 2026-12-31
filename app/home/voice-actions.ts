"use server";

// Filing what was said, once the person has checked it. Each kind goes through
// the same save its own screen uses, so a spoken to-do and a typed one are the
// same row. Every field is checked again here: this is reachable from a browser.

import { revalidatePath } from "next/cache";
import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import { hasModuleAccess } from "@/lib/module-access";
import { getUserTimezone } from "@/lib/timezone";
import { zonedIso } from "@/lib/calendar-items";
import { BOOKS } from "@/lib/scripture";
import { cleanItem, noteRow, placeOf, planJson, planLines, problem, MAX_ITEMS, type VoiceItem } from "@/lib/voice-items";
import { scheduleWorkout } from "@/app/health/workout/actions";
import { groupsForExercise } from "@/app/health/workout/_lib/build-plan";
import { addMeal } from "@/app/health/nutrition/actions";
import { saveItem } from "./family/calendar/actions";
import { addReminder, addTodo } from "./actions";

export type Filed = { ok: true; name: string; href: string } | { ok: false; error: string };

const logSafe = (value: unknown): string => {
  const text = value instanceof Error ? value.message : String(value ?? "");
  return text.replace(/[\r\n]/g, "");
};

/** One answer for each item, in order. One that fails doesn't stop the rest. */
export async function fileItems(raw: unknown[]): Promise<Filed[]> {
  const list = Array.isArray(raw) ? raw.slice(0, MAX_ITEMS) : [];
  const user = await getCurrentUser();
  if (!user) return list.map(() => ({ ok: false, error: "Sign in first." }));
  const tz = getUserTimezone(user.user_metadata);
  const out: Filed[] = [];
  for (const r of list) {
    const item = cleanItem(r);
    const wrong = item ? problem(item) : "There is nothing here to save.";
    if (!item || wrong) { out.push({ ok: false, error: wrong }); continue; }
    try {
      const error = await file(item, user.id, tz);
      if (error) console.error("[voice] not saved:", logSafe(item.kind), logSafe(error));
      out.push(error ? { ok: false, error: "This one didn’t save. Try again." } : { ok: true, ...placeOf(item) });
    } catch (e) {
      console.error("[voice] not saved:", logSafe(item.kind), logSafe(e instanceof Error ? e.message : e));
      out.push({ ok: false, error: "This one didn’t save. Try again." });
    }
  }
  return out;
}

async function file(i: VoiceItem, userId: string, tz: string): Promise<string | undefined> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createServiceClient() as any;
  switch (i.kind) {
    case "event": case "date":
      return (await saveItem({ kind: i.kind, title: i.title, date: i.date, endDate: null, time: i.time || null, endTime: i.endTime || null, repeat: i.repeat, location: "", notes: i.text, family: false })).error;
    case "todo":
      return (await addTodo({ title: i.title, due_date: i.date || null, priority: i.high ? "high" : "medium" })).error;
    case "reminder": case "work":
      return (await addReminder({
        title: i.title, notes: i.text || null,
        due_at: zonedIso(i.date, i.time || "09:00", tz), recurrence: i.repeat,
        category: i.kind === "work" ? "work" : i.category,
        source_app: i.kind === "work" ? "career" : "hub",
      })).error;
    case "workout": {
      const plan = planLines(i.text);
      const some = plan.exercises.length + plan.cardio.length > 0;
      return (await scheduleWorkout({
        label: i.title, scheduledDate: i.date, scheduledTime: i.time || "09:00", reminderMin: 30,
        // With no plan yet, the schedule offers the builder instead.
        planEncoded: some ? Buffer.from(planJson(plan, groupsForExercise)).toString("base64") : null,
      })).error;
    }
    case "meal":
      return (await addMeal({ date: i.date, meal_type: i.meal, name: i.title, calories_est: null, notes: i.text || null })).error;
    case "shopping": {
      const { error } = await db.schema("hub").from("shopping_items").insert({ item: i.title, circle_owner_id: userId, added_by: userId });
      revalidatePath("/home/family/shopping");
      return error?.message;
    }
    case "step": {
      if (!(await hasModuleAccess(userId, "career"))) return "No access to Career";
      const { data: goal } = await db.schema("career").from("career_goals").select("id").eq("id", i.goalId).eq("user_id", userId).maybeSingle();
      if (!goal) return "Goal not found";
      const { error } = await db.schema("career").from("career_milestones").insert({ goal_id: goal.id, user_id: userId, title: i.title, target_date: i.date || null });
      revalidatePath("/career");
      return error?.message;
    }
    case "bible": {
      const row = noteRow(i, (b) => BOOKS[b].id);
      if (row) {
        const { error } = await db.schema("bible").from("notes").insert({ user_id: userId, ...row });
        revalidatePath("/bible/notes");
        return error?.message;
      }
    }
    // A reflection with no passage is kept in the journal.
    case "journal": {
      const { error } = await db.schema("hub").from("journal_entries").insert({ user_id: userId, title: i.title || (i.kind === "bible" ? "Bible reflection" : null), content: i.text });
      revalidatePath("/home/journal");
      return error?.message;
    }
  }
}
