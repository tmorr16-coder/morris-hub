import Anthropic from "@anthropic-ai/sdk";
import { NextRequest, NextResponse } from "next/server";
import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import { hasModuleAccess } from "@/lib/module-access";
import { getUserTimezone } from "@/lib/timezone";
import { MODEL_BALANCED } from "@/lib/models";
import { CONTEXT_RULE, withAppContext } from "@/lib/ai/context";
import { logEvent } from "@/lib/usage";
import { recordFailure, clearFailures } from "@/lib/system-events";
import { EXERCISE_TEMPLATES, CARDIO_ACTIVITIES } from "@/app/health/workout/exercise-library";
import { applyLevel, buildPlan, groupsFromWords } from "@/app/health/workout/_lib/build-plan";
import { addDays, REPEATS } from "@/lib/calendar-items";
import { cleanItem, withDefaults, KINDS, MAX_ITEMS, MAX_WORDS, MEALS, REMINDER_CATEGORIES, type VoiceItem } from "@/lib/voice-items";

export const runtime = "nodejs";
export const maxDuration = 60;

const client = new Anthropic();
const recent = new Map<string, number[]>();

const RULES = `You sort what a person said out loud into separate things to file in their family app. The words come from speech to text, so fix obvious mishearings, drop filler, and never add anything they did not say.

Return one item for each separate thing. Kinds:
- todo: something to do. A date only if they gave one.
- reminder: something to be reminded of on a day or at a time.
- work: a to-do or reminder about their job, colleagues, clients or a work meeting to prepare for.
- event: an appointment or plan that happens at a set day or time (dentist, dinner, a game).
- date: a birthday, anniversary or other date to remember. These repeat yearly unless they said otherwise.
- workout: exercise they plan to do. One item for each day. Workouts do not repeat in the app, so for "every Monday" make one for each date in the next two weeks.
- bible: a reflection, prayer or thought about scripture, a sermon or their Bible reading.
- journal: a personal thought or note that is not about scripture.
- shopping: something to buy at a store. One item for each product.
- meal: something they ate or are eating.
- step: a step toward one of the career goals in the app context. Only when it clearly fits that goal; otherwise use work.

Fields:
- title: short, starting with a capital, without the date, time or words like "remind me to". Keep people's names. For a shopping item include the amount. For bible and journal, a few words that name the thought.
- text: for bible and journal, their own words in the first person, tidied into sentences, not summarised or added to. For workout, one exercise on each line written "Name 3x10" or "Running 30 min 3 mi", using a name from the library in the app context when it is the same exercise; leave empty when they named no exercises. For reminder, work, event and todo, the place or details if they gave any. Otherwise empty.
- date: YYYY-MM-DD, from the calendar in the app context. "Friday" is the next Friday to come. Empty when they gave none.
- time: 24-hour HH:MM. Empty when they gave none. "Morning" is 09:00, "afternoon" 14:00, "evening" or "tonight" 19:00. A bare hour is the likelier one for the activity: "dinner at 7" is 19:00.
- endTime: when an event ends, 24-hour HH:MM, only if they said.
- repeat: only when they said it repeats.
- category: for a reminder, the closest fit.
- high: true only when they said it is urgent or important.
- meal: which meal, for kind meal.
- passage: the Bible reference, like "Romans 8:28" or "Psalm 23". Only one they named or quoted word for word. Otherwise empty.
- goalId: for a step, the goal's id from the app context. Otherwise empty.

If they correct themselves, keep only the correction. If nothing can be filed, return no items.`;

const text = { type: "string" } as const;
const SCHEMA = {
  type: "object", additionalProperties: false, required: ["items"],
  properties: {
    items: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        required: ["kind", "title", "text", "date", "time", "endTime", "repeat", "category", "high", "meal", "passage", "goalId"],
        properties: {
          kind: { type: "string", enum: [...KINDS] }, title: text, text, date: text, time: text, endTime: text,
          repeat: { type: "string", enum: REPEATS.map(([r]) => r) }, category: { type: "string", enum: [...REMINDER_CATEGORIES] },
          high: { type: "boolean" }, meal: { type: "string", enum: [...MEALS] }, passage: text, goalId: text,
        },
      },
    },
  },
};

/** "Leg day" names muscles, not exercises, so the builder's own plan fills it in. */
function withPlan(i: VoiceItem): VoiceItem {
  if (i.kind !== "workout" || i.text) return i;
  const t = i.title.toLowerCase();
  const words = [t, ...(/\blegs?\b|lower body/.test(t) ? ["quads", "hamstrings", "glutes", "calves"] : []), ...(/\bpush\b|upper body/.test(t) ? ["chest", "shoulders", "triceps"] : []),
    ...(/\bpull\b|\bback\b|upper body/.test(t) ? ["lats", "biceps"] : []), ...(/\barms?\b/.test(t) ? ["biceps", "triceps"] : [])];
  const plan = applyLevel(buildPlan(groupsFromWords(words)), "intermediate");
  return { ...i, text: plan.map((e) => `${e.name} ${e.sets}x${e.reps}`).join("\n") };
}

/** Words in, items to check out. Nothing is saved here. */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = await req.json().catch(() => null);
  const said = typeof body?.text === "string" ? body.text.trim() : "";
  if (!said) return NextResponse.json({ error: "Say or type something first." }, { status: 400 });
  if (said.length > MAX_WORDS) return NextResponse.json({ error: "That’s too much at once. Try it in parts." }, { status: 400 });

  const ms = Date.now();
  for (const [id, times] of recent) if (times.at(-1)! < ms - 600_000) recent.delete(id);
  const times = (recent.get(user.id) ?? []).filter((t) => t > ms - 600_000);
  if (times.length >= 40) return NextResponse.json({ error: "Wait a few minutes and try again." }, { status: 429 });
  recent.set(user.id, [...times, ms]);

  const tz = getUserTimezone(user.user_metadata);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(ms);
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createServiceClient() as any;
  const goals: { id: string; title: string }[] = (await hasModuleAccess(user.id, "career"))
    ? (await db.schema("career").from("career_goals").select("id, title").eq("user_id", user.id).eq("status", "active").limit(20)).data ?? []
    : [];

  // Dates are looked up, not worked out: a model asked for "a week from Friday" does better reading a list.
  const calendar = Array.from({ length: 21 }, (_, n) => {
    const d = addDays(today, n);
    return `${new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })} ${d}${n === 0 ? " (today)" : n === 1 ? " (tomorrow)" : ""}`;
  }).join("\n");
  const context = [
    `It is ${now} on the person's clock.`, `Calendar:\n${calendar}`,
    `Career goals:\n${goals.map((g) => `${g.id}: ${g.title}`).join("\n") || "none"}`,
    `Exercise library: ${EXERCISE_TEMPLATES.map((e) => e.name).join(", ")}`,
    `Cardio: ${CARDIO_ACTIVITIES.map((c) => c.name).join(", ")}`,
  ].join("\n\n");

  try {
    const res = await client.messages.create({
      model: MODEL_BALANCED,
      max_tokens: 8000,
      system: `${RULES}\n\n${CONTEXT_RULE}`,
      messages: withAppContext([{ role: "user", content: `What they said:\n${said}` }], context),
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    });
    if (res.stop_reason !== "end_turn") throw new Error(`Sorting stopped early: ${res.stop_reason}`);
    const out = res.content.find((b) => b.type === "text");
    const raw = JSON.parse(out?.type === "text" ? out.text : "{}") as { items?: unknown[] };
    const items = (Array.isArray(raw.items) ? raw.items : []).slice(0, MAX_ITEMS)
      .map(cleanItem).filter((i): i is VoiceItem => !!i)
      .map((i) => (i.kind === "step" && !goals.some((g) => g.id === i.goalId) ? { ...i, kind: "work" as const, goalId: "" } : i))
      .map((i) => withPlan(withDefaults(i, today, now)));
    void logEvent({ eventType: "ai_query", userId: user.id, metadata: { feature: "voice" }, tokensIn: res.usage.input_tokens, tokensOut: res.usage.output_tokens });
    await clearFailures("app", "voice-sort");
    return NextResponse.json({ items, goals, today });
  } catch (e) {
    await recordFailure({ source: "app", subject: "voice-sort", userId: user.id, message: e instanceof Error ? e.message : "Sorting failed" });
    return NextResponse.json({ error: "We couldn’t sort that just now. Your words are still here, so try again." }, { status: 502 });
  }
}
