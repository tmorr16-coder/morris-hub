import { shortDate, type BankStatus } from "@/lib/finance/bank-status";

/** One line per bank: how old its balances are, and what to do if they're stuck. */
export function BankLines({ banks }: { banks: BankStatus[] }) {
  return (
    <div className="plain-card">
      {banks.map((b) => (
        <div key={b.key} className="line">
          <span className="line-main">
            <b>{b.name}</b>
            <small style={b.behind ? { color: "var(--danger)" } : undefined}>{b.asOf ? `Balances from ${shortDate(b.asOf)}` : b.accounts ? "No balances yet" : "No accounts here"}</small>
            {b.problem && <small>{b.problem}</small>}
          </span>
        </div>
      ))}
    </div>
  );
}
