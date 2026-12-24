"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export function NextStepCard({ goalId, stepId, title, goal, due }: { goalId: string; stepId: string; title: string; goal: string; due: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function done() {
    setBusy(true); setErr("");
    const res = await fetch(`/api/career/goals/${goalId}/milestones`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: stepId, completed: true }),
    }).catch(() => null);
    if (res?.ok) router.refresh(); else setErr("That didn’t save. Try again.");
    setBusy(false);
  }
  return (
    <div className="hero hero--career">
      <div><p>Next step. {due}</p><strong>{title}</strong><p>For: {goal}</p></div>
      <div className="two-up">
        <button type="button" className="btn2" onClick={done} disabled={busy}>{busy ? "Saving…" : "I did this"}</button>
        <Link className="btn2 btn2--ghost" href={`/career/goals/${goalId}`}>Open goal</Link>
      </div>
      {err && <p role="alert">{err}</p>}
    </div>
  );
}
