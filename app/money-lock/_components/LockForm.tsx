"use client";

import { useEffect, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { saveMoneyPin, unlockMoney } from "../actions";
import { PinField } from "./PinField";

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

export default function LockForm({ next, waitUntil, mode, triedReset }: { next: string; waitUntil: string | null; mode: "unlock" | "reset"; triedReset: boolean }) {
  const [busy, start] = useTransition();
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [wait, setWait] = useState(mode === "reset" ? null : waitUntil);
  const [err, setErr] = useState<string | null>(triedReset ? "That sign-in was more than 10 minutes ago. Sign in again to reset your PIN." : null);
  const [forgot, setForgot] = useState(triedReset);

  // The wait ends on its own; nobody should have to reload to find out.
  useEffect(() => {
    if (!wait) return;
    const t = setTimeout(() => { setWait(null); setErr(null); }, Math.max(0, Math.min(2 ** 31 - 1, Date.parse(wait) - Date.now())));
    return () => clearTimeout(t);
  }, [wait]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (mode === "reset" && pin !== again) return setErr("Those two don’t match.");
    start(async () => {
      const r = mode === "reset" ? await saveMoneyPin(pin, null, true) : await unlockMoney(pin);
      // A full load, so nothing drawn while locked is reused.
      if (r.ok) { window.location.replace(next); return; }
      setPin(""); setAgain(""); setErr(r.error ?? null); if (r.waitUntil) setWait(r.waitUntil);
    });
  };
  const signIn = async () => {
    setErr(null);
    const back = encodeURIComponent("/money-lock?reset=1");
    const { error } = await createClient().auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${window.location.origin}/auth/callback?next=${back}`, queryParams: { prompt: "select_account" } } });
    if (error) setErr("Google sign-in didn’t open. Try again.");
  };

  return (
    <>
      <form className="stack" onSubmit={submit}>
        <PinField label={mode === "reset" ? "New 6-digit PIN" : "PIN"} value={pin} onChange={setPin} fresh={mode === "reset"} autoFocus />
        {mode === "reset" && <PinField label="Same PIN again" value={again} onChange={setAgain} fresh />}
        <button type="submit" className="btn2 btn2--primary" disabled={busy || !!wait || pin.length < (mode === "reset" ? 6 : 4)}>{busy ? "Checking…" : mode === "reset" ? "Save and open Money" : "Unlock"}</button>
        <div role="alert">{(err || wait) && <p className="err">{err ?? "Too many wrong tries."}{wait ? ` Try again after ${clock(wait)}.` : ""}</p>}</div>
      </form>
      {mode === "unlock" && (forgot ? (
        <div className="stack"><p className="ios-subhead">Sign in with Google again to choose a new PIN.</p><button type="button" className="btn2" onClick={signIn}>Sign in with Google</button></div>
      ) : <button type="button" className="text-btn text-btn--start" onClick={() => setForgot(true)}>Forgot your PIN?</button>)}
    </>
  );
}
