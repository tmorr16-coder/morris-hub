export const dynamic = "force-dynamic";
export const maxDuration = 300; // a forced sync runs from here

import { createServiceClient } from "@/lib/supabase/server";
import { requireFinanceAccess } from "@/lib/finance/access";
import { getUserTimezone } from "@/lib/timezone";
import { detectRecurring } from "@/lib/finance/insights";
import { nextPayday } from "@/lib/finance/free-to-spend";
import { subscriptions, upcoming } from "@/lib/finance/bills";
import { isChecking, loadBills, loadMoney } from "@/lib/finance/load";
import { LargeTitle } from "@/components/ios";
import { MoneyTabs } from "../../_components/MoneyTabs";
import BillsClient from "./_components/BillsClient";

export default async function BillsPage() {
  const { user } = await requireFinanceAccess();
  const svc = createServiceClient();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: getUserTimezone(user.user_metadata) }).format(new Date());
  const from = new Date(Date.parse(`${today}T12:00:00Z`) - 400 * 86_400_000).toISOString().slice(0, 10);
  const [{ accounts, txns }, saved] = await Promise.all([loadMoney(svc, user.id, from), loadBills(svc, user.id)]);
  const found = detectRecurring(txns.filter((t) => !t.pending), today);
  const cash = new Set(accounts.filter(isChecking).map((a) => a.id));

  return (
    <div className="ios-scroll">
      <LargeTitle title="Money" />
      <MoneyTabs current="Bills" />
      <BillsClient today={today} saved={saved} due={upcoming(saved, found, today, 45, cash.size ? cash : null).filter((d) => !d.habit)} subs={subscriptions(saved, found)}
        foundPayday={saved.some((b) => b.kind === "paycheck") ? null : nextPayday(txns, today)} hasBank={accounts.length > 0} />
    </div>
  );
}
