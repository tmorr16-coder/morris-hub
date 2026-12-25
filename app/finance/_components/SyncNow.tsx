"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { BankStatus } from "@/lib/finance/bank-status";
import { BankLines } from "./BankLines";
import { syncAll, type SyncOutcome } from "../dashboard/actions";

function ago(iso: string | null, now: number) {
  if (!iso) return "Not synced yet";
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  return m < 2 ? "Synced just now" : m < 60 ? `Synced ${m} minutes ago` : m < 120 ? "Synced an hour ago" : m < 1440 ? `Synced ${Math.floor(m / 60)} hours ago` : m < 2880 ? "Synced yesterday" : `Synced ${Math.floor(m / 1440)} days ago`;
}

export default function SyncNow({ last, behind }: { last: string | null; behind: BankStatus[] }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [res, setRes] = useState<SyncOutcome | null>(null);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => { const t = () => setNow(Date.now()); t(); const i = setInterval(t, 60_000); return () => clearInterval(i); }, [last]);

  const sync = () => start(async () => {
    setRes(null);
    const r = await syncAll().catch(() => ({ ok: false, error: "The sync didn’t finish. Check your connection and try again." }));
    setRes(r);
    router.refresh();
  });
  const say = busy ? "Reading your banks. This can take a minute." : res ? (res.ok ? (res.synced ? `Done. ${res.synced} new transaction${res.synced === 1 ? "" : "s"}.` : "Done. Nothing new since last time.") : res.error) : now === null ? " " : ago(last, now);

  return (
    <div className="page-pad" style={{ paddingBottom: 0 }}>
      <div className="row-between">
        <span className={res && !res.ok ? "err" : "muted"} role="status">{say}</span>
        <button type="button" className="btn2 btn2--sm" onClick={sync} disabled={busy}>{busy ? "Syncing…" : "Sync now"}</button>
      </div>
      {!busy && behind.length > 0 && (
        <section className="stack" style={{ gap: 8, marginTop: 12 }}>
          <h2 className="sec-title">{behind.length === 1 ? "1 bank is behind" : `${behind.length} banks are behind`}</h2>
          <div className="cols"><div className="col"><BankLines banks={behind} /></div><div className="col col--tight">
          <a className="btn2" href="https://beta-bridge.simplefin.org/" target="_blank" rel="noreferrer">Fix it at SimpleFIN</a>
          <p className="ios-footnote muted">Sign in to the bank you already have there. Adding it a second time makes duplicate accounts here. Then come back and sync.</p>
          </div></div>
        </section>
      )}
      {res?.ok && !busy && <p className="ios-footnote muted">SimpleFIN, the bank feed, gets new activity from most banks about once a day, so today’s purchases may not be in yet.</p>}
    </div>
  );
}
