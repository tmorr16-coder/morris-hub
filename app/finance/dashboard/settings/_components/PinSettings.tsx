"use client";

import { useState, useTransition } from "react";
import { lockMoney, removeMoneyPin, saveMoneyPin } from "@/app/money-lock/actions";
import { PinField } from "@/app/money-lock/_components/PinField";

export default function PinSettings({ hasPin }: { hasPin: boolean }) {
  const [mode, setMode] = useState<"view" | "set" | "remove">("view");
  const [current, setCurrent] = useState("");
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, start] = useTransition();
  const go = (m: typeof mode) => { setMode(m); setCurrent(""); setPin(""); setAgain(""); setMsg(null); };

  const submit = (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (mode === "set" && pin !== again) return setMsg({ text: "Those two don’t match.", bad: true });
    start(async () => {
      const r = mode === "remove" ? await removeMoneyPin(current) : await saveMoneyPin(pin, hasPin ? current : null);
      if (r.error) { setCurrent(""); return setMsg({ text: r.waitUntil ? `${r.error} Try again after ${new Date(r.waitUntil).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.` : r.error, bad: true }); }
      const done = mode === "remove" ? "Your PIN is removed." : "Your new PIN is set.";
      go("view"); setMsg({ text: done });
    });
  };

  return (
    <div className="stack">
      <div>
        <b>Money PIN</b>
        <p className="ios-subhead muted">{hasPin ? "Money locks 15 minutes after you stop using it." : "No PIN is set, so anyone using your signed-in device can open Money."}</p>
      </div>
      {mode === "view" ? (
        <div className="chip-row">
          <button type="button" className="btn2 btn2--sm" onClick={() => go("set")}>{hasPin ? "Change PIN" : "Set a PIN"}</button>
          {hasPin && <button type="button" className="btn2 btn2--sm" onClick={() => start(async () => { await lockMoney(); window.location.assign("/home"); })}>Lock now</button>}
          {hasPin && <button type="button" className="text-btn text-btn--danger" onClick={() => go("remove")}>Remove</button>}
        </div>
      ) : (
        <form className="stack" onSubmit={submit}>
          {hasPin && <PinField label="Current PIN" value={current} onChange={setCurrent} autoFocus />}
          {mode === "set" && <><PinField label="New 6-digit PIN" value={pin} onChange={setPin} fresh autoFocus={!hasPin} /><PinField label="Same PIN again" value={again} onChange={setAgain} fresh /></>}
          <div className="two-up">
            <button type="submit" className={`btn2 ${mode === "remove" ? "btn2--danger" : "btn2--primary"}`} disabled={busy || (hasPin && current.length < 4) || (mode === "set" && (pin.length < 6 || again.length < 6))}>{busy ? "Saving…" : mode === "remove" ? "Remove PIN" : "Save PIN"}</button>
            <button type="button" className="btn2" onClick={() => go("view")}>Cancel</button>
          </div>
        </form>
      )}
      <div role="status">{msg && <p className={msg.bad ? "err" : "ios-subhead"}>{msg.text}</p>}</div>
    </div>
  );
}
