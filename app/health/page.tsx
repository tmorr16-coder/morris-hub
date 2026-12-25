// Personal, frequently-updated health data — always render fresh so a manual
// Apple Health export (or a new sync) shows immediately instead of being masked
// by a stale ISR cache.
export const dynamic = "force-dynamic";

import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUserId, getCurrentUserName } from "@/lib/health/auth";
import { type CombinedWorkoutRow } from "./_components/ActivityHistoryCard";
import { type TrendMetric, type TrendPoint } from "./_components/MetricTrendsCard";
import Link from "next/link";
import { LargeTitle, Group, Cell, RadialGauge, Sparkline } from "@/components/ios";
import { HealthTabs } from "./_components/HealthTabs";
import { clockLabel, minsOfClock } from "@/lib/day-brief";
import { getUserTimezone, startOfTodayInTz } from "@/lib/timezone";
import { evaluateResult } from "@/lib/health/biomarkers";

// latest value + windowed delta for a trend metric
function trendSummary(m: TrendMetric): { value: string; delta: string; color: string } | null {
  if (!m.points.length) return null;
  const latest = m.points[m.points.length - 1].value;
  const d = latest - m.points[0].value;
  const improving = m.invertDelta ? d < 0 : d > 0;
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return {
    value: `${r1(latest)}${m.unit ? ` ${m.unit}` : ""}`,
    delta: d === 0 ? "no change" : `${d > 0 ? "▲" : "▼"} ${Math.abs(r1(d))} over ${m.points.length}d`,
    color: d === 0 ? "var(--ios-label-2)" : improving ? "var(--ios-green)" : "var(--ios-red)",
  };
}

function workoutMeta(w: CombinedWorkoutRow): string {
  const parts: string[] = [];
  if (w.duration_sec != null) parts.push(`${Math.round(w.duration_sec / 60)} min`);
  if (w.distance_m != null) parts.push(`${(w.distance_m / 1609.344).toFixed(1)} mi`);
  if (w.calories != null) parts.push(`${Math.round(w.calories)} cal`);
  const d = new Date(w.timestamp);
  parts.push(d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }));
  return parts.join(" · ");
}

// ── helpers ───────────────────────────────────────────────────────────────────

function relativeTime(isoTs: string): string {
  const mins = Math.floor((Date.now() - new Date(isoTs).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function toMiles(value: number, unit: string): number {
  const u = (unit ?? "km").toLowerCase();
  if (u === "mi" || u === "miles") return value;
  if (u === "km") return value / 1.60934;
  return value / 1609.344;
}

function toLocalDate(d: Date): string {
  return d.toLocaleDateString("sv");
}

// ── page ──────────────────────────────────────────────────────────────────────

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const trends = (await searchParams).view === "trends";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createAdminClient() as any;
  const [userId, userName] = await Promise.all([getCurrentUserId(), getCurrentUserName()]);


  // Weight goal + timezone + Move goal from user metadata
  const { data: { user: authUser } } = await db.auth.admin.getUserById(userId);
  const targetWeightLbs: number | null = (authUser?.user_metadata?.target_weight_lbs as number | null) ?? null;
  const tz = getUserTimezone(authUser?.user_metadata);
  const moveGoal: number = Number(authUser?.user_metadata?.move_goal) || 1300;

  const now = new Date();
  // "Today" boundaries in the user's timezone (default Eastern) so daily totals
  // match the watch instead of the server's UTC day.
  const todayStart = startOfTodayInTz(tz);
  const tomorrowStart = new Date(todayStart);
  tomorrowStart.setDate(tomorrowStart.getDate() + 1);
  const sevenDaysAgo = new Date(todayStart);
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
  const thirtyDaysAgo = new Date(todayStart);
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 14); // 14 days reduces egress vs 30

  const [
    { data: appleLastRow },
    { data: ouraLastSyncRow },
    { data: withingsLastRow },
    { data: stepsRows },
    { data: energyRows },
    { data: distanceRows },
    { data: hrRows },
    { data: mealRows },
    { data: recentAppleWorkoutRows },
    { data: recentSessionRows },
    { data: hrvRows },
    { data: restingHrRows },
    { data: sleepScoreRows },
    { data: weightRows },
    { data: recentLabRows },
    { data: latestBodyCompRow },
  ] = await Promise.all([
    // Per-source last sync times
    db.from("apple_health_metrics")
      .select("created_at")
      .eq("user_id", userId).eq("source", "apple_health")
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("apple_health_metrics")
      .select("created_at")
      .eq("user_id", userId).eq("source", "oura")
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("apple_health_metrics")
      .select("created_at")
      .eq("user_id", userId).eq("source", "withings")
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
    // Activity — last 7 days. We show the most RECENT day that has data (today
    // if present, else the latest available), grouped per day so multi-day data
    // never overcounts. Apple (Watch) is preferred per day, Oura is the fallback.
    db.from("apple_health_metrics")
      .select("value, source, timestamp")
      .eq("user_id", userId)
      .in("metric_name", ["step_count", "steps", "Step Count", "Steps"])
      .gte("timestamp", sevenDaysAgo.toISOString()),
    db.from("apple_health_metrics")
      .select("value, source, timestamp")
      .eq("user_id", userId)
      .in("metric_name", ["active_energy", "active_energy_burned", "calories", "Active Energy", "Active Energy Burned"])
      .gte("timestamp", sevenDaysAgo.toISOString()),
    db.from("apple_health_metrics")
      .select("value, unit, source, timestamp")
      .eq("user_id", userId)
      .in("metric_name", ["walking_running_distance", "Walking + Running Distance", "Walking Running Distance"])
      .gte("timestamp", sevenDaysAgo.toISOString()),
    // Heart rate — try instantaneous first, fall back to resting
    db.from("apple_health_metrics")
      .select("value, metric_name")
      .eq("user_id", userId).eq("source", "apple_health")
      .in("metric_name", ["heart_rate", "Heart Rate", "resting_heart_rate", "Resting Heart Rate"])
      .order("timestamp", { ascending: false })
      .limit(1),
    // Today's nutrition summary
    db.from("meals")
      .select("calories_est")
      .eq("user_id", userId)
      .eq("date", new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now)),
    // Recent workouts (last 7 days) — device-synced
    db.from("apple_health_workouts")
      .select("id, timestamp, workout_type, duration_sec, distance_m, calories")
      .eq("user_id", userId)
      .gte("timestamp", sevenDaysAgo.toISOString())
      .order("timestamp", { ascending: false })
      .limit(50),
    // Recent workouts (last 7 days) — manually logged
    db.from("workout_sessions")
      .select("id, date, type, duration_min, distance_miles")
      .eq("user_id", userId)
      .gte("date", toLocalDate(sevenDaysAgo))
      .order("date", { ascending: false })
      .limit(50),
    // 14-day trend data — capped at 200 rows each to bound egress
    db.from("apple_health_metrics")
      .select("timestamp, value")
      .eq("user_id", userId)
      .in("metric_name", ["hrv", "HRV", "heart_rate_variability", "HeartRateVariabilitySDNN"])
      .gte("timestamp", thirtyDaysAgo.toISOString())
      .order("timestamp", { ascending: true })
      .limit(200),
    db.from("apple_health_metrics")
      .select("timestamp, value")
      .eq("user_id", userId)
      .in("metric_name", ["resting_heart_rate", "Resting Heart Rate", "RestingHeartRate"])
      .gte("timestamp", thirtyDaysAgo.toISOString())
      .order("timestamp", { ascending: true })
      .limit(200),
    db.from("apple_health_metrics")
      .select("timestamp, value")
      .eq("user_id", userId)
      .eq("source", "oura")
      .eq("metric_name", "sleep_score")
      .gte("timestamp", thirtyDaysAgo.toISOString())
      .order("timestamp", { ascending: true })
      .limit(200),
    db.from("apple_health_metrics")
      .select("timestamp, value")
      .eq("user_id", userId)
      .eq("source", "withings")
      .eq("metric_name", "weight")
      .gte("timestamp", thirtyDaysAgo.toISOString())
      .order("timestamp", { ascending: true })
      .limit(200),
    // Most recent lab results. Fetching a window and picking the newest
    // collection date in memory keeps this to one round trip — the date
    // isn't known until the rows come back.
    db.from("health_lab_results")
      .select("collected_on, value, ref_low, ref_high, ref_text, flag, biomarker_key")
      .eq("user_id", userId)
      .order("collected_on", { ascending: false })
      .limit(150),
    db.from("health_body_composition")
      .select("measured_on, weight_lbs, body_fat_pct, skeletal_muscle_lbs")
      .eq("user_id", userId)
      .order("measured_on", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  // ── Oura scores ───────────────────────────────────────────────────────────
  const sevenDaysAgoIso = sevenDaysAgo.toISOString();
  const [
    { data: readinessRow },
    { data: activityRow },
    { data: sleepScoreRow },
  ] = await Promise.all([
    db.from("apple_health_metrics")
      .select("value")
      .eq("user_id", userId).eq("source", "oura").eq("metric_name", "readiness_score")
      .gte("timestamp", sevenDaysAgoIso)
      .order("timestamp", { ascending: false }).limit(1).maybeSingle(),
    db.from("apple_health_metrics")
      .select("value")
      .eq("user_id", userId).eq("source", "oura").eq("metric_name", "activity_score")
      .gte("timestamp", sevenDaysAgoIso)
      .order("timestamp", { ascending: false }).limit(1).maybeSingle(),
    db.from("apple_health_metrics")
      .select("value")
      .eq("user_id", userId).eq("source", "oura").eq("metric_name", "sleep_score")
      .gte("timestamp", sevenDaysAgoIso)
      .order("timestamp", { ascending: false }).limit(1).maybeSingle(),
  ]);

  // ── Derived values ────────────────────────────────────────────────────────

  type ScoreRow = { value: number } | null;
  // Only ever show REAL Oura scores. A missing row renders an empty gauge ("—"),
  // never a fabricated number — fake vitals must not masquerade as the user's own.
  const SCORES = [
    { label: "Readiness", row: readinessRow  as ScoreRow, color: "#34C759" },
    { label: "Activity",  row: activityRow   as ScoreRow, color: "#356FB0" },
    { label: "Recovery",  row: sleepScoreRow as ScoreRow, color: "#5E5CE6" },
  ].map((s) => ({
    label: s.label,
    color: s.color,
    value: s.row?.value != null ? Math.round(s.row.value) : null,
  }));
  const hasAnyScore = SCORES.some((s) => s.value != null);

  // Per-source sync timestamps
  type SyncRow = { created_at: string } | null;
  const syncSources = [
    { key: "watch",    icon: "⌚", label: "Watch",    ts: (appleLastRow    as SyncRow)?.created_at ?? null },
    { key: "oura",     icon: "💍", label: "Oura",     ts: (ouraLastSyncRow as SyncRow)?.created_at ?? null },
    { key: "withings", icon: "⚖️", label: "Withings", ts: (withingsLastRow as SyncRow)?.created_at ?? null },
  ].filter((s) => s.ts !== null) as { key: string; icon: string; label: string; ts: string }[];

  type ActRow = { value: number; source?: string; timestamp?: string; unit?: string };
  const tzFmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz }); // -> YYYY-MM-DD in the user's tz
  const todayKey = tzFmt.format(now);
  // Day key must reflect the USER's timezone: Apple stores instantaneous UTC
  // timestamps (convert to tz), while Oura stores a daily summary at UTC-midnight
  // that already represents a local calendar day (use its date directly).
  const dayKeyFor = (r: ActRow): string =>
    r.source === "oura" ? (r.timestamp ?? "").slice(0, 10) : tzFmt.format(new Date(r.timestamp ?? 0));
  // Most recent day that has data. Within a day, Apple (Watch) is preferred, then
  // Oura — never summed together. Returns the day's total + which day it is.
  const latestDay = (rows: ActRow[] | null, toVal: (r: ActRow) => number): { total: number; day: string } | null => {
    const byDay = new Map<string, { apple: number; oura: number; hasApple: boolean; hasOura: boolean }>();
    for (const r of rows ?? []) {
      const day = dayKeyFor(r);
      if (!day) continue;
      const d = byDay.get(day) ?? { apple: 0, oura: 0, hasApple: false, hasOura: false };
      const v = toVal(r);
      if (r.source === "oura") { d.oura += v; d.hasOura = true; }
      else { d.apple += v; d.hasApple = true; }
      byDay.set(day, d);
    }
    for (const day of [...byDay.keys()].sort().reverse()) {
      const d = byDay.get(day)!;
      if (d.hasApple) return { total: d.apple, day };
      if (d.hasOura) return { total: d.oura, day };
    }
    return null;
  };
  const dayLabel = (day: string): string => {
    if (day === todayKey) return "today";
    const [y, m, d] = day.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  };
  const stepsDay = latestDay(stepsRows as ActRow[] | null, (r) => r.value);
  const energyDay = latestDay(energyRows as ActRow[] | null, (r) => r.value);
  const distanceDay = latestDay(distanceRows as ActRow[] | null, (r) => toMiles(r.value, r.unit ?? "km"));
  const steps: number | null = stepsDay ? Math.round(stepsDay.total) : null;
  const activeEnergyCal: number | null = energyDay ? Math.round(energyDay.total) : null;
  const distanceMiles: number | null = distanceDay ? parseFloat(distanceDay.total.toFixed(2)) : null;

  const hrRow = (hrRows as { value: number; metric_name: string }[] | null)?.[0] ?? null;
  const heartRateBpm: number | null = hrRow?.value ?? null;
  const heartRateLabel = hrRow?.metric_name?.includes("resting") ? "Resting HR" : "Heart Rate";

  type MealRow = { calories_est: number | null };
  const mealData = (mealRows as MealRow[] | null) ?? [];
  const todayCalories = mealData.reduce((sum, m) => sum + (m.calories_est ?? 0), 0);
  const mealCount = mealData.length;

  // Combine device-synced + manually-logged workouts into one list so the
  // activity grid and the workout list below it always agree — previously
  // manually-logged workout_sessions lit up the "active" grid but never
  // appeared in the recent-workouts list, which only read apple_health_workouts.
  type AppleWorkoutRow = { id: string; timestamp: string; workout_type: string; duration_sec: number | null; distance_m: number | null; calories: number | null };
  type SessionRow = { id: string; date: string; type: string; duration_min: number | null; distance_miles: number | null };
  // Dedupe duplicate Apple workout rows (same start + type) — re-exports can
  // create duplicates since apple_health_workouts has no unique index.
  const seenAppleWorkout = new Set<string>();
  const appleWorkouts: CombinedWorkoutRow[] = ((recentAppleWorkoutRows as AppleWorkoutRow[] | null) ?? [])
    .filter((w) => {
      const k = `${w.timestamp}|${w.workout_type}`;
      if (seenAppleWorkout.has(k)) return false;
      seenAppleWorkout.add(k);
      return true;
    })
    .map((w) => ({
      id: w.id,
      timestamp: w.timestamp,
      workout_type: w.workout_type,
      duration_sec: w.duration_sec,
      distance_m: w.distance_m,
      calories: w.calories,
      source: "apple_health" as const,
    }));
  const manualWorkouts: CombinedWorkoutRow[] = ((recentSessionRows as SessionRow[] | null) ?? []).map((s) => ({
    id: s.id,
    timestamp: `${s.date}T12:00:00`,
    workout_type: s.type,
    duration_sec: s.duration_min != null ? s.duration_min * 60 : null,
    distance_m: s.distance_miles != null ? s.distance_miles * 1609.344 : null,
    calories: null,
    source: "manual" as const,
  }));
  const recentWorkouts: CombinedWorkoutRow[] = [...appleWorkouts, ...manualWorkouts]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  // ── 30-day trend metrics ─────────────────────────────────────────────────

  type RawTrendRow = { timestamp: string; value: number };

  function toTrendPoints(rows: RawTrendRow[] | null): TrendPoint[] {
    if (!rows?.length) return [];
    // Deduplicate to one value per day (last reading wins)
    const byDate = new Map<string, number>();
    for (const r of rows) {
      const d = r.timestamp.slice(0, 10);
      byDate.set(d, r.value);
    }
    return Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, value]) => ({ date, value }));
  }

  const trendMetrics: TrendMetric[] = [
    {
      key: "hrv",
      label: "HRV",
      unit: "ms",
      color: "var(--color-moss)",
      points: toTrendPoints(hrvRows as RawTrendRow[] | null),
    },
    {
      key: "restingHr",
      label: "Resting HR",
      unit: "bpm",
      color: "var(--color-slate)",
      points: toTrendPoints(restingHrRows as RawTrendRow[] | null),
      invertDelta: true,
    },
    {
      key: "sleep",
      label: "Sleep Score",
      unit: "",
      color: "#6366f1",
      points: toTrendPoints(sleepScoreRows as RawTrendRow[] | null),
    },
    {
      key: "weight",
      label: "Weight",
      unit: "lbs",
      color: "var(--color-accent)",
      points: toTrendPoints(weightRows as RawTrendRow[] | null),
      invertDelta: true,
      goalValue: targetWeightLbs ?? undefined,
    },
  ];

  // ── Latest lab panel ──────────────────────────────────────────────────
  type LabRow = {
    collected_on: string;
    value: number | null;
    ref_low: number | null;
    ref_high: number | null;
    ref_text: string | null;
    flag: string | null;
    biomarker_key: string | null;
  };
  const labRows = (recentLabRows as LabRow[] | null) ?? [];
  const latestLabDate = labRows[0]?.collected_on ?? null;
  const latestLabPanel = latestLabDate ? labRows.filter((r) => r.collected_on === latestLabDate) : [];
  const labsOutOfRange = latestLabPanel.filter((r) => {
    const s = evaluateResult({
      value: r.value,
      refLow: r.ref_low,
      refHigh: r.ref_high,
      refText: r.ref_text,
      biomarkerKey: r.biomarker_key,
      labFlag: r.flag,
    });
    return s === "high" || s === "low";
  }).length;

  type BodyCompRow = { measured_on: string; weight_lbs: number | null; body_fat_pct: number | null; skeletal_muscle_lbs: number | null } | null;
  const latestBodyComp = latestBodyCompRow as BodyCompRow;

  const fmtRecordDate = (iso: string): string => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  };

  // What's planned for today, for the card at the top.
  const { data: planned } = await db.from("scheduled_workouts")
    .select("id, label, scheduled_time, plan_encoded")
    .eq("user_id", userId).eq("completed", false).eq("scheduled_date", todayKey)
    .order("scheduled_time", { ascending: true }).limit(1).maybeSingle();

  // Empty-state handling: when no device is feeding data, lead with one
  // onboarding card instead of rows of "—" / "No data yet".
  const hasDeviceData = steps != null || activeEnergyCal != null || distanceMiles != null || heartRateBpm != null;
  const trendsWithData = trendMetrics.filter((m) => trendSummary(m) != null);

  return (
    <div className="ios-scroll">
      <LargeTitle title="Health" avatarInitial={(userName || "T")[0]?.toUpperCase()} />
      <HealthTabs current={trends ? "Trends" : "Today"} />

      {trends ? <>
      {!hasAnyScore && trendsWithData.length === 0 && (
        <div className="page-pad stack">
          <p className="ios-subhead">Trends appear after a few days of readings from Apple Health, Oura or Withings.</p>
          <Link className="btn2 btn2--primary" href="/health/settings/integrations">Connect a device</Link>
        </div>
      )}
      {hasAnyScore && (
        <div className="ios-list" style={{ margin: "8px 16px 0", padding: "18px 8px", display: "flex", justifyContent: "space-around" }}>
          {SCORES.map((s) => (
            <RadialGauge
              key={s.label}
              value={s.value != null ? s.value / 100 : 0}
              color={s.color}
              label={s.label}
              center={<span className="ios-num ios-hero-num" style={{ fontSize: 23, color: s.value != null ? undefined : "var(--ios-label-2)" }}>{s.value != null ? s.value : "—"}</span>}
            />
          ))}
        </div>
      )}

      {trendsWithData.length > 0 && (
      <Group header="Trends" footer="Last 14 days.">
        {trendsWithData.map((m) => {
          const t = trendSummary(m);
          const vals = m.points.map((p) => p.value);
          return (
            <div key={m.key} className="ios-cell">
              <span className="ios-cell-body">
                <span className="ios-cell-title">{m.label}</span>
                <span className="ios-cell-sub" style={{ color: t ? t.color : "var(--ios-label-2)" }}>{t ? t.delta : "No data yet"}</span>
              </span>
              {vals.length >= 2 && <Sparkline points={vals} color="var(--ios-tint)" width={92} height={32} />}
              <span className="ios-num" style={{ width: 66, textAlign: "right", fontWeight: 600 }}>{t ? t.value : "—"}</span>
            </div>
          );
        })}
      </Group>
      )}

      {recentWorkouts.length > 0 && (
        <Group header="Recent workouts">
          {recentWorkouts.slice(0, 5).map((w) => (
            <Cell key={w.id} href="/health/train" title={w.workout_type} subtitle={workoutMeta(w)} />
          ))}
        </Group>
      )}

      </> : (
      <div className="page-pad stack stack--lg">
        <section className="hero hero--health">
          <div>
            <strong>{planned ? planned.label || "Workout" : "What are we working?"}</strong>
            <p>{planned ? (planned.scheduled_time ? `On your plan for ${clockLabel(minsOfClock(planned.scheduled_time))} today.` : "On your plan for today.") : "Nothing planned today. Pick body parts and get a workout."}</p>
          </div>
          <Link className="btn2" href={planned?.plan_encoded ? `/health/workout?plan=${encodeURIComponent(planned.plan_encoded)}` : planned ? "/health/train" : "/health/workout/builder"}>{planned?.plan_encoded ? "Start" : planned ? "Open" : "Choose body parts"}</Link>
        </section>

<div className="cols"><div className="col">
        <section className="stack">
          <h2 className="sec-title">Log something</h2>
          <div className="two-up">
            <Link className="tile tile--plain" href="/health/nutrition"><b>Meal</b><span>{mealCount ? `${todayCalories.toLocaleString()} calories so far` : "Nothing logged yet"}</span></Link>
            <Link className="tile tile--plain" href="/health/medications"><b>Medicines</b><span>Your list and doses</span></Link>
            <Link className="tile tile--plain" href="/health/workout/log"><b>Workout</b><span>One you just did</span></Link>
            <Link className="tile tile--plain" href="/health/records/vitals"><b>Blood pressure</b><span>And other vitals</span></Link>
          </div>
        </section>

</div><div className="col">
        <section className="stack">
          <h2 className="sec-title">Right now</h2>
          {hasDeviceData || trendsWithData.length > 0 ? (
            <div className="plain-card">
              {steps != null && stepsDay && <Reading name="Steps" note={stepsDay.day === todayKey ? "Today so far" : dayLabel(stepsDay.day)} value={steps.toLocaleString()} />}
              {activeEnergyCal != null && energyDay && <Reading name="Move" note={`${Math.round((activeEnergyCal / moveGoal) * 100)}% of your ${moveGoal.toLocaleString()} calorie goal${energyDay.day === todayKey ? "" : `, ${dayLabel(energyDay.day)}`}`} value={activeEnergyCal.toLocaleString()} />}
              {distanceMiles != null && distanceDay && <Reading name="Distance" note={distanceDay.day === todayKey ? "Today so far" : dayLabel(distanceDay.day)} value={`${distanceMiles} mi`} />}
              {heartRateBpm != null && <Reading name={heartRateLabel === "Resting HR" ? "Resting heart rate" : "Heart rate"} note="Latest reading" value={`${heartRateBpm} bpm`} />}
              {trendMetrics.filter((m) => (m.key === "sleep" || m.key === "weight") && m.points.length > 0).map((m) => { const last = m.points[m.points.length - 1]; return <Reading key={m.key} name={m.label === "Sleep Score" ? "Sleep score" : m.label} note={dayLabel(last.date) === "today" ? "Today" : dayLabel(last.date)} value={`${Math.round(last.value * 10) / 10}${m.unit ? ` ${m.unit}` : ""}`} />; })}
            </div>
          ) : <><p className="ios-subhead muted">Connect Apple Health, Oura or Withings to see steps, sleep, heart rate and weight here.</p><Link className="btn2" href="/health/settings/integrations">Connect a device</Link></>}
        </section>

        <div className="plain-card">
          <Link className="line" href="/health/records"><span className="line-main"><b>{latestLabPanel.length ? "Latest labs" : "Medical records"}</b><small>{latestLabPanel.length ? `${fmtRecordDate(latestLabDate!)}, ${latestLabPanel.length} results` : latestBodyComp ? `Body scan, ${fmtRecordDate(latestBodyComp.measured_on)}` : "Add a lab report, scan or vitals"}</small></span>{latestLabPanel.length > 0 && <span className="line-num" style={labsOutOfRange ? { color: "var(--danger)" } : undefined}>{labsOutOfRange ? `${labsOutOfRange} out of range` : "All in range"}</span>}</Link>
          <Link className="line" href="/health/advisor"><span className="line-main"><b>Advisor</b><small>Your last 30 days, and what to do next</small></span></Link>
          <Link className="line" href="/health/settings/integrations"><span className="line-main"><b>Devices</b><small>{syncSources.length ? syncSources.map((x) => `${x.label} ${relativeTime(x.ts)}`).join(", ") : "None connected"}</small></span></Link>
        </div>
</div></div>
      </div>
      )}
      <div style={{ height: 12 }} />
    </div>
  );
}

function Reading({ name, note, value }: { name: string; note: string; value: string }) {
  return <div className="line"><span className="line-main"><b>{name}</b><small>{note}</small></span><span className="line-num">{value}</span></div>;
}
