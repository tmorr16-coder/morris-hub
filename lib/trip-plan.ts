// The parts of a trip a person fills in: what to pack, what to do each day,
// and what it costs. Stored together on the trip, so it's cleaned on the way in.
import type { TripSegment } from "./trips";

export interface PackItem { id: string; t: string; w: string; on: boolean }
export interface DayItem { id: string; d: string; time: string | null; t: string }
export interface CostItem { id: string; t: string; amount: number }
export interface TripPlan { pack: PackItem[] | null; days: DayItem[]; budget: number | null; costs: CostItem[] }

export const EMPTY_PLAN: TripPlan = { pack: null, days: [], budget: null, costs: [] };
const str = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
const money = (v: unknown) => { const n = Math.round(Number(v) * 100) / 100; return Number.isFinite(n) && n >= 0 && n <= 1_000_000 ? n : null; };
const list = (v: unknown, max: number) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === "object").slice(0, max) as Record<string, unknown>[];

export function cleanPlan(raw: unknown): TripPlan {
  const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    pack: Array.isArray(p.pack) ? list(p.pack, 200).map((x) => ({ id: str(x.id, 40), t: str(x.t, 80), w: str(x.w, 30) || "Other", on: !!x.on })).filter((x) => x.id && x.t) : null,
    days: list(p.days, 200).map((x) => ({ id: str(x.id, 40), d: str(x.d, 10), time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(x.time)) ? String(x.time) : null, t: str(x.t, 120) })).filter((x) => x.id && x.t && /^\d{4}-\d\d-\d\d$/.test(x.d)),
    budget: p.budget == null || p.budget === "" ? null : money(p.budget),
    costs: list(p.costs, 200).map((x) => ({ id: str(x.id, 40), t: str(x.t, 80), amount: money(x.amount) ?? 0 })).filter((x) => x.id && x.t && x.amount > 0),
  };
}

/** A starting list for this trip. Counts follow the nights, and a week of clothes is plenty for a longer one. */
export function suggestPacking(nights: number, segments: TripSegment[], driving: boolean): PackItem[] {
  const n = Math.min(Math.max(nights, 1) + 1, 8), fly = !driving && segments.some((s) => s.kind === "flight");
  const abroad = segments.some((s) => s.kind === "flight" && s.start_tz && s.end_tz && s.start_tz.split("/")[0] !== s.end_tz.split("/")[0]);
  const groups: [string, string[]][] = [
    ["Documents", ["ID", ...(abroad ? ["Passport"] : []), "Cards and some cash", ...(fly ? ["Boarding passes"] : []), "Insurance cards"]],
    ["Clothes", [`${n} tops`, `${Math.max(2, Math.ceil(n / 2))} bottoms`, `${n} sets of underwear and socks`, "Sleepwear", "Comfortable shoes", "One nicer outfit", "Jacket"]],
    ["Bathroom", ["Toothbrush and toothpaste", "Deodorant", "Medicines", fly ? "Liquids under 3.4 ounces" : "Shampoo and soap"]],
    ["Electronics", ["Phone charger", "Headphones", "Battery pack", ...(abroad ? ["Plug adapter"] : [])]],
    ["Before you go", [...(driving ? ["Snacks and water for the car", "Phone mount"] : ["Something for the flight"]), "Lock up and set the thermostat"]],
  ];
  return groups.flatMap(([w, items], g) => items.map((t, i) => ({ id: `s${g}${i}`, t, w, on: false })));
}
