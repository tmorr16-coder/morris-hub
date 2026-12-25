export const dynamic = "force-dynamic";

import { financeLocked } from "@/lib/finance/pin";
import { redirect } from "next/navigation";
import { getCurrentUser, createServiceClient } from "@/lib/supabase/server";
import { getPreferences } from "@/lib/prefs";
import { getAccount, getPositions, getAlpacaStatus, type AlpacaPosition } from "@/lib/alpaca";
import { fetchQuotes, type Quote } from "@/lib/stocks";
import { getUserInvestmentIdeas } from "@/lib/investment-ideas";
import Link from "next/link";
import { LargeTitle } from "@/components/ios";
import AlpacaCard from "./_components/AlpacaCard";

function usd(n: number, maxFrac = 0): string {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: maxFrac });
}

function Change({ pct }: { pct: number }) {
  const up = pct >= 0;
  return (
    <span className="ios-num ios-footnote" style={{ color: up ? "light-dark(#14733A, #5FD08A)" : "var(--danger)" }}>
      {up ? "Up" : "Down"} {Math.abs(pct).toFixed(2)}%
    </span>
  );
}

export default async function InvestmentsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/");

  const prefs = await getPreferences(user.id);
  if (!prefs.app_access?.includes("investments")) redirect("/home");

  const watched = prefs.watched_stocks ?? [];
  const [alpaca, account, positions, quotes, ideas] = await Promise.all([
    getAlpacaStatus(user.id).catch(() => ({ connected: false, isPaper: true })),
    getAccount(user.id).catch(() => null),
    getPositions(user.id).catch(() => [] as AlpacaPosition[]),
    fetchQuotes(watched).catch(() => [] as Quote[]),
    getUserInvestmentIdeas(user.id).catch(() => []),
  ]);
  const brokerageConnected = alpaca.connected;

  // Employee stock-plan "potential value": vested balance + unvested/pending
  // grants (RSUs, restricted ESPP) imported into manual_accounts. Kept separate
  // from the Alpaca equity hero so paper-trading equity stays accurate.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const svc = createServiceClient() as any;
  const { data: manualRows } = await svc
    .schema("finance")
    .from("manual_accounts")
    .select("balance, unvested_value")
    .eq("user_id", user.id)
    .not("unvested_value", "is", null);
  const stockPlanRows = (manualRows ?? []) as { balance: number | null; unvested_value: number | null }[];
  const stockPlanVested = stockPlanRows.reduce((s, r) => s + (r.balance ?? 0), 0);
  const stockPlanUnvested = stockPlanRows.reduce((s, r) => s + (r.unvested_value ?? 0), 0);
  const hasStockPlan = stockPlanUnvested > 0 && !(await financeLocked(user.id));

  const equity = account ? Number(account.equity) : null;
  const lastEquity = account ? Number(account.last_equity) : null;
  const dayChange = equity != null && lastEquity != null ? equity - lastEquity : null;
  const dayPct = dayChange != null && lastEquity ? (dayChange / lastEquity) * 100 : null;
  const up = (dayChange ?? 0) >= 0;

  const topHoldings = [...positions]
    .sort((a, b) => Number(b.market_value) - Number(a.market_value))
    .slice(0, 4);

  const lines = (l: Quote[]) => l.map((q) => (
    <Link key={q.symbol} href="/investments/stocks" className="line"><span className="line-main"><b>{q.shortName}</b><small>{q.symbol}</small></span><span style={{ textAlign: "right" }}><span className="ios-num" style={{ display: "block", fontWeight: 600 }}>{usd(q.price, 2)}</span><Change pct={q.changePercent} /></span></Link>
  ));
  const invested = positions.reduce((n, p) => n + Number(p.market_value), 0);

  return (
    <div className="ios-scroll">
      <LargeTitle title="Investments" />
      <div className="page-pad stack stack--lg" style={{ "--section": "light-dark(#8A5A00, #E9B65A)" } as React.CSSProperties}>
        {brokerageConnected && equity != null && (
          <div className="hero hero--money"><div>
            <p>{alpaca.isPaper ? "Practice account" : "Brokerage account"}</p>
            <strong className="hero-num">{usd(equity)}</strong>
            {dayChange != null && <p>{Math.abs(dayChange) < 0.01 ? "No change today" : `${up ? "Up" : "Down"} ${usd(Math.abs(dayChange), 2)}${dayPct != null ? ` (${Math.abs(dayPct).toFixed(2)}%)` : ""} today`}{account ? `. ${usd(Number(account.cash))} in cash` : ""}</p>}
          </div></div>
        )}
        {brokerageConnected && equity == null && <p className="err" role="alert">Your brokerage didn’t answer. Try again in a moment.</p>}

<div className="cols"><div className="col">
        {hasStockPlan && (
          <section className="stack">
            <h2 className="sec-title">Company stock</h2>
            <div className="plain-card">
              <div className="line"><span className="line-main"><b>Yours now</b><small>Vested</small></span><span className="ios-num">{usd(stockPlanVested)}</span></div>
              <div className="line"><span className="line-main"><b>Still to come</b><small>Granted but not vested, so it can change</small></span><span className="ios-num">{usd(stockPlanUnvested)}</span></div>
            </div>
          </section>
        )}

        {topHoldings.length > 0 && (
          <section className="stack">
            <div className="row-between"><h2 className="sec-title">What you own</h2><Link className="text-btn" href="/investments/stocks">{positions.length > topHoldings.length ? `All ${positions.length}` : "Trade"}</Link></div>
            <div className="plain-card">
              {topHoldings.map((p) => {
                const share = invested > 0 ? (Number(p.market_value) / invested) * 100 : 0;
                return (
                  <Link key={p.asset_id} href="/investments/stocks" style={{ display: "block", color: "inherit", padding: "12px 0", borderTop: "1px solid var(--ios-separator)", marginTop: -1 }}>
                    <span className="row-between"><b>{p.symbol}</b><span className="ios-num">{usd(Number(p.market_value))}</span></span>
                    <span className="meter" style={{ display: "block", margin: "8px 0 6px" }}><i style={{ width: `${share}%` }} /></span>
                    <span className="row-between ios-footnote muted"><span>{Number(p.qty).toLocaleString("en-US")} shares, {Math.round(share)}% of what you own</span><Change pct={Number(p.change_today) * 100} /></span>
                  </Link>
                );
              })}
            </div>
            {topHoldings.length > 1 && invested > 0 && Number(topHoldings[0].market_value) / invested > 0.4 && <p className="ios-footnote muted">{topHoldings[0].symbol} is {Math.round((Number(topHoldings[0].market_value) / invested) * 100)}% of this account, so its ups and downs will be yours too.</p>}
          </section>
        )}

</div><div className="col">
        <section className="stack">
          <div className="row-between"><h2 className="sec-title">Watching</h2><Link className="text-btn" href="/investments/stocks">{watched.length ? "Edit" : "Add"}</Link></div>
          {quotes.length > 0 ? <div className="plain-card">{lines(quotes)}</div> : <p className="muted">{watched.length ? "Prices didn’t load. Try again in a moment." : "Add a stock and its price shows here."}</p>}
        </section>

        <section className="stack">
          <h2 className="sec-title">Research</h2>
          <div className="plain-card">
            <Link href="/investments/stocks" className="line"><span className="line-main"><b>Look up a stock</b><small>Price, news and a deeper report</small></span></Link>
            <Link href="/investments/ideas" className="line"><span className="line-main"><b>Your ideas</b><small>{ideas.length ? `${ideas.length} saved` : "Save something to think about later"}</small></span></Link>
            <Link href="/finance/retirement" className="line"><span className="line-main"><b>Retirement plan</b><small>How this fits the long run</small></span></Link>
          </div>
        </section>

        <section className="stack">
          <h2 className="sec-title">{brokerageConnected ? "Your brokerage connection" : "Connect a brokerage"}</h2>
          <AlpacaCard configured={brokerageConnected} isPaper={alpaca.isPaper} />
        </section>
</div></div>
      </div>
    </div>
  );
}
