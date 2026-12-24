// "How much can I actually spend before I'm paid again?"
//
// Checking, minus what is due first. Everything here is read from the
// transactions already synced: paychecks and bills are both found by their
// rhythm. A bill that lands on a credit card is left out, because the money
// leaves checking when the card is paid, not when the card is charged.

import { savedPayday, upcoming, type SavedBill } from "./bills";
import { detectRecurring, flowOf, type InsightTx } from "./insights";

export interface DueItem { name: string; amount: number; date: string; estimated: boolean }
export interface FreeToSpend {
  checking: number;
  due: DueItem[];
  dueTotal: number;
  free: number;
  /** Next payday, or null when no paycheck rhythm was found. */
  payday: string | null;
  /** The day the figure runs to. */
  until: string;
}

const DAY = 86_400_000;
const at = (d: string) => Date.parse(`${d}T12:00:00Z`);
const plus = (d: string, n: number) => new Date(at(d) + n * DAY).toISOString().slice(0, 10);
const gap = (a: string, b: string) => Math.round((at(b) - at(a)) / DAY);
const median = (l: number[]) => { const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** The next payday, from the rhythm of the largest repeating deposit. */
export function nextPayday(txns: InsightTx[], today: string): string | null {
  const groups = new Map<string, InsightTx[]>();
  for (const t of txns) {
    if (flowOf(t) !== "income") continue;
    const k = (t.merchant_name ?? t.name).toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  let best: { date: string; size: number } | null = null;
  for (const g of groups.values()) {
    const days = [...new Set(g.map((t) => t.date))].sort();
    if (days.length < 3) continue;
    const every = Math.round(median(days.slice(1).map((d, i) => gap(days[i], d))));
    if (every < 6 || every > 35) continue;
    let d = days[days.length - 1];
    if (gap(d, today) > every * 2) continue; // that job, or that deposit, has stopped
    while (d <= today) d = plus(d, every);
    const size = median(g.map((t) => -t.amount));
    if (!best || size > best.size) best = { date: d, size };
  }
  return best?.date ?? null;
}

const CARD_PAYMENT = /credit c(ar)?d|card (pymt|payment|autopay)|\bcrd\b|epay|e-payment|autopay|amex|american express|discover|cardmember|applecard/i;

/**
 * The card payment itself, from the rhythm of earlier ones. The purchases are
 * left out above because they reach checking this way, so without this the
 * figure would quietly promise money the card is about to take.
 */
export function cardPaymentsDue(txns: InsightTx[], cash: Set<string>): DueItem[] {
  const groups = new Map<string, InsightTx[]>();
  for (const t of txns) {
    if (t.amount <= 0 || t.pending || !cash.has(t.account_id) || flowOf(t) !== "transfer") continue;
    const name = t.merchant_name ?? t.name;
    if (!CARD_PAYMENT.test(name)) continue;
    const k = name.toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const out: DueItem[] = [];
  for (const g of groups.values()) {
    g.sort((a, b) => a.date.localeCompare(b.date));
    if (g.length < 2) continue;
    const every = Math.round(median(g.slice(1).map((t, i) => gap(g[i].date, t.date))));
    if (every < 25 || every > 36) continue;
    out.push({ name: "Credit card payment", amount: Math.round(median(g.slice(-3).map((t) => t.amount)) * 100) / 100, date: plus(g[g.length - 1].date, every), estimated: true });
  }
  return out;
}

export function freeToSpend(input: {
  checking: number;
  /** Accounts whose charges come straight out of checking. */
  cashAccountIds: Set<string>;
  txns: InsightTx[];
  today: string;
  /** Bills and paychecks entered by hand. They win over what the feed suggests. */
  saved?: SavedBill[];
}): FreeToSpend {
  const { checking, cashAccountIds, txns, today, saved = [] } = input;
  const payday = savedPayday(saved, today) ?? nextPayday(txns, today);
  const until = payday ?? plus(today, 14);
  const bills = upcoming(saved, detectRecurring(txns, today), today, Math.max(0, gap(today, until) - 1), cashAccountIds)
    .filter((d) => !d.onCard).map(({ name, amount, date, estimated }) => ({ name, amount, date, estimated }));
  const cards = cardPaymentsDue(txns, cashAccountIds).filter((d) => d.date < until && gap(d.date, today) <= 7);
  const due = [...bills, ...cards].sort((a, b) => a.date.localeCompare(b.date));
  const dueTotal = Math.round(due.reduce((s, d) => s + d.amount, 0) * 100) / 100;
  return { checking, due, dueTotal, free: Math.round((checking - dueTotal) * 100) / 100, payday, until };
}
