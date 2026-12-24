// What's due and when: bills entered by hand, joined to the ones found in the
// bank feed. Pure, so the same answer feeds the Bills screen and "free to spend".

import type { RecurringSeries } from "./insights";

export type Every = "week" | "2weeks" | "month" | "quarter" | "year" | "once";
export type BillKind = "bill" | "subscription" | "paycheck" | "skip";
export interface SavedBill {
  id: string; name: string; amount: number; every: Every; next_due: string;
  kind: BillKind; autopay: boolean; on_card: boolean; match_key: string | null;
}
export interface Due {
  key: string; id: string | null; name: string; amount: number; date: string;
  estimated: boolean; autopay: boolean; onCard: boolean; overdue: boolean;
  /** The merchant key, on one found in the bank feed. */
  found: string | null; subscription: boolean;
  /** Regular but not owed, like a weekly grocery run. Counts against "free to spend", isn't listed as a bill. */
  habit?: boolean;
}
export const EVERY_LABEL: Record<Every, string> = { week: "Every week", "2weeks": "Every 2 weeks", month: "Every month", quarter: "Every 3 months", year: "Every year", once: "Just once" };
const PER_MONTH: Record<Every, number> = { week: 52 / 12, "2weeks": 26 / 12, month: 1, quarter: 1 / 3, year: 1 / 12, once: 0 };
const CADENCE: Record<RecurringSeries["cadence"], Every> = { Weekly: "week", Biweekly: "2weeks", Monthly: "month", Quarterly: "quarter", Annual: "year" };

const at = (d: string) => new Date(`${d}T12:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const plus = (d: string, n: number) => { const x = at(d); x.setUTCDate(x.getUTCDate() + n); return iso(x); };

/** The nth date after `start`. Counted from the start each time, so a bill due on the 31st goes 31, 28, 31 and not 31, 28, 28. */
export function occurrence(start: string, every: Every, n: number): string {
  if (every === "once") return start;
  if (every === "week" || every === "2weeks") return plus(start, n * (every === "week" ? 7 : 14));
  const months = n * (every === "month" ? 1 : every === "quarter" ? 3 : 12), s = at(start);
  const y = s.getUTCFullYear(), m = s.getUTCMonth() + months, last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(y, m, Math.min(s.getUTCDate(), last), 12)));
}
/** After "Paid": the first date later than the one just paid. */
export const afterPaid = (b: Pick<SavedBill, "next_due" | "every">) => occurrence(b.next_due, b.every, 1);
/** The first date on or after today. */
function firstFrom(start: string, every: Every, today: string): string {
  if (start >= today || every === "once") return start;
  for (let n = 1; n < 3000; n++) { const d = occurrence(start, every, n); if (d >= today) return d; }
  return start;
}

const SUBSCRIPTION = /entertain|stream|subscription|software|digital|tv|music|gym|fitness|general services/i;

/** Everything due from now to `today + days`, soonest first. Unpaid ones stay until they're marked. */
export function upcoming(saved: SavedBill[], found: RecurringSeries[], today: string, days: number, cash: Set<string> | null = null): Due[] {
  const end = plus(today, days), out: Due[] = [];
  const claimed = new Set(saved.map((b) => b.match_key).filter(Boolean));
  const push = (d: Omit<Due, "key" | "overdue">) => out.push({ ...d, key: `${d.id ?? d.found}:${d.date}`, overdue: d.date < today });
  for (const b of saved) {
    if (b.kind === "skip" || b.kind === "paycheck") continue;
    const start = b.autopay ? firstFrom(b.next_due, b.every, today) : b.next_due;
    for (let n = 0; n < 60; n++) {
      const date = occurrence(start, b.every, n);
      if (date > end || (n > 0 && b.every === "once")) break;
      if (b.autopay && date < today) break;
      push({ id: b.id, name: b.name, amount: b.amount, date, estimated: false, autopay: b.autopay, onCard: b.on_card, found: null, subscription: b.kind === "subscription" });
    }
  }
  for (const r of found) {
    if (r.status === "lapsed" || claimed.has(r.key)) continue;
    for (let n = 0; n < 60; n++) {
      const date = occurrence(r.nextExpected, CADENCE[r.cadence], n);
      if (date > end) break;
      // A charge a few days late is still expected; one weeks late was paid some other way.
      if (date < plus(today, -7)) continue;
      push({ id: null, name: r.merchant, amount: r.variable ? r.amount : r.lastAmount, date, estimated: r.variable, autopay: true, onCard: cash ? !cash.has(r.accountId) : false, found: r.key, subscription: !r.variable && SUBSCRIPTION.test(r.category), habit: r.variable && (r.cadence === "Weekly" || r.cadence === "Biweekly") });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
}

export interface Subscription { id: string | null; found: string | null; name: string; amount: number; every: Every; monthly: number; wentUp: number | null }
export function subscriptions(saved: SavedBill[], found: RecurringSeries[]): Subscription[] {
  const claimed = new Set(saved.map((b) => b.match_key).filter(Boolean));
  return [
    ...saved.filter((b) => b.kind === "subscription").map((b) => ({ id: b.id, found: null, name: b.name, amount: b.amount, every: b.every, monthly: b.amount * PER_MONTH[b.every], wentUp: null })),
    ...found.filter((r) => r.status !== "lapsed" && !claimed.has(r.key) && !r.variable && SUBSCRIPTION.test(r.category))
      .map((r) => ({ id: null, found: r.key, name: r.merchant, amount: r.lastAmount, every: CADENCE[r.cadence], monthly: r.lastAmount * PER_MONTH[CADENCE[r.cadence]], wentUp: r.priceChange && r.priceChange > 0 ? r.priceChange : null })),
  ].sort((a, b) => b.monthly - a.monthly);
}

/** The next paycheck entered by hand, if any. */
export function savedPayday(saved: SavedBill[], today: string): string | null {
  return saved.filter((b) => b.kind === "paycheck").map((b) => firstFrom(b.next_due, b.every, plus(today, 1))).filter((d) => d > today).sort()[0] ?? null;
}
