export const dynamic = "force-dynamic";
export const maxDuration = 300; // a forced sync runs from here

import { createServiceClient } from "@/lib/supabase/server";
import { requireFinanceAccess } from "@/lib/finance/access";
import { getPreferences } from "@/lib/prefs";
import { LargeTitle } from "@/components/ios";
import { getUserTimezone } from "@/lib/timezone";
import { MONEY } from "../../_components/color";
import { MoneyTabs } from "../../_components/MoneyTabs";
import { flowOf, labelForPrimary } from "@/lib/finance/insights";
import { primaryOf } from "@/lib/finance/spending";
import { evaluateBudgets, loadBudgetTransactions, loadRecentAlerts, suggestLimit } from "@/lib/finance/budgets";
import BudgetList, { type BudgetRowData, type CategoryOption } from "./_components/BudgetList";

// Budgets.
//
// Opening this screen is also when the month's alerts are raised — every
// standing is recomputed, anything newly crossed is written once, and a
// reminder lands on Today. The daily bank sync does the same pass, so a limit
// crossed overnight is on Today in the morning whether or not anyone opens
// this page.

/* eslint-disable @typescript-eslint/no-explicit-any */

const fmt = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
const KIND_LABEL = { warn: "Close to the limit", over: "Over the limit", projected: "Heading over" } as const;

export default async function BudgetsPage() {
  const { user } = await requireFinanceAccess();
  const svc = createServiceClient() as any;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: getUserTimezone(user.user_metadata) }).format(new Date());

  const [txns, prefs] = await Promise.all([loadBudgetTransactions(svc, user.id, today), getPreferences(user.id).catch(() => null)]);
  const { statuses, tables } = await evaluateBudgets(svc, user.id, today, { txns });
  const alerts = tables.ok ? await loadRecentAlerts(svc, user.id) : [];
  const smsAvailable = !!prefs?.phone_number && prefs?.sms_notifications_enabled !== false;

  // Categories worth budgeting: everything the household has actually spent in
  // over the last three months, with what it has cost, plus "all spending".
  const month = today.slice(0, 7);
  const perCat = new Map<string, Map<string, number>>();
  for (const t of txns) {
    if (flowOf(t) !== "spend") continue;
    const p = primaryOf(t); if (!p) continue;
    const m = t.date.slice(0, 7); if (m === month) continue;
    const mm = perCat.get(p) ?? new Map<string, number>();
    mm.set(m, (mm.get(m) ?? 0) + t.amount); perCat.set(p, mm);
  }
  const categories: CategoryOption[] = [
    { value: "*", label: "All spending", suggested: suggestLimit(txns, "*", today), recentMonthly: suggestLimit(txns, "*", today) },
    ...[...perCat.entries()].map(([p, mm]) => {
      const vals = [...mm.values()];
      const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
      return { value: p, label: labelForPrimary(p), suggested: suggestLimit(txns, p, today), recentMonthly: Math.round(avg), avg };
    }).sort((a, b) => b.avg - a.avg).map((c) => ({ value: c.value, label: c.label, suggested: c.suggested, recentMonthly: c.recentMonthly })),
  ];

  const rows: BudgetRowData[] = statuses.map((s) => ({
    id: s.budget.id, category: s.budget.category, label: s.label, limit: s.limit, spent: s.spent, pct: s.pct, projected: s.projected,
    remaining: s.remaining, daysLeft: s.daysLeft, perDayLeft: s.perDayLeft, state: s.state, warnAtPct: s.budget.warn_at_pct, notifySms: s.budget.notify_sms, count: s.txnIds.length,
  }));
  // "All spending" already contains the category budgets; adding it on top
  // showed a household with a $5,000 envelope and an $800 food budget as
  // "$5,800 budgeted".
  const totalRows = rows.some((r) => r.category === "*") ? rows.filter((r) => r.category === "*") : rows;
  const totalLimit = totalRows.reduce((a, r) => a + r.limit, 0);
  const totalSpent = totalRows.reduce((a, r) => a + r.spent, 0);
  const daysLeft = rows[0]?.daysLeft ?? 0;
  const over = rows.filter((r) => r.state === "over").length;
  const close = rows.filter((r) => r.state === "warn" || r.state === "projected").length;

  return (
    <div className="ios-scroll">
      <LargeTitle title="Money" />
      <MoneyTabs current="Spending" />
      <div className="page-pad stack stack--lg" style={{ "--section": MONEY } as React.CSSProperties}>
        <div>
          <h2 className="sec-title">Monthly limits</h2>
          <p className="muted">{rows.length ? `${over ? `${over} over` : close ? `${close} close` : "All on track"}, ${daysLeft} day${daysLeft === 1 ? "" : "s"} left in ${new Date(`${today}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" })}` : "Set a limit and you’ll hear before you pass it."}</p>
        </div>
        {!tables.ok ? <p className="err" role="alert">Your limits didn’t load. Try again in a moment.</p> : (
          <>
            {rows.length > 1 && (
              <div className="hero hero--money"><div>
                <p>{totalSpent > totalLimit ? "Over your limits by" : "Left across your limits"}</p>
                <strong className="hero-num">{fmt(Math.abs(totalLimit - totalSpent))}</strong>
                <p>{fmt(totalSpent)} of {fmt(totalLimit)} spent</p>
              </div></div>
            )}
            <BudgetList rows={rows} categories={categories} smsAvailable={smsAvailable} />
            <section className="stack">
              <h2 className="sec-title">Alerts</h2>
              {alerts.length === 0 ? <p className="muted">None yet. You’ll see one here and on Today when a limit is close, passed, or likely to be.</p> : (
                <div className="plain-card">
                  {alerts.map((a) => (
                    <div key={a.id} className="line"><span className="line-main"><b>{KIND_LABEL[a.kind]}</b><small>{a.message}</small></span><span className="ios-footnote muted">{new Date(a.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span></div>
                  ))}
                </div>
              )}
            </section>
            <p className="ios-footnote muted">Counts what has posted since the 1st. Transfers between your own accounts and card payments are left out.</p>
          </>
        )}
      </div>
    </div>
  );
}
