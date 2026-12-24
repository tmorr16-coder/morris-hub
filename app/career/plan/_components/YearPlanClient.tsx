"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { STEP_KINDS, type Step } from "@/lib/career-steps";
import type { YearPlan } from "@/lib/year-plan";
import { saveYearPlan } from "../actions";

export interface PlanGoal { id: string; title: string; status: string; target_date: string | null }
interface Back { work: number; talks: number; learned: number; steps: number; finished: number; wins: { id: string; title: string; date: string }[] }
const by = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" });

export default function YearPlanClient({ year, goals, steps, initial, back }: { year: number; goals: PlanGoal[]; steps: Step[]; initial: YearPlan | null; back: Back }) {
  const router = useRouter();
  const [p, setP] = useState<YearPlan>(initial ?? { year, proud: "", stop: "", focus: goals.filter((g) => g.status === "active").map((g) => g.id), done: false });
  const [step, setStep] = useState(1);
  const [err, setErr] = useState("");
  const [busy, start] = useTransition();
  const picked = goals.filter((g) => p.focus.includes(g.id)), dropped = goals.filter((g) => g.status === "active" && !p.focus.includes(g.id));

  const go = (to: number | "finish" | "leave", href?: string) => start(async () => {
    setErr("");
    const r = await saveYearPlan({ ...p, year, done: to === "finish" ? true : p.done }).catch(() => ({ error: "That didn’t save. Check your connection and try again." }));
    if (r.error) return setErr(r.error);
    if (typeof to === "number") { setStep(to); document.querySelector(".ios-scroll")?.scrollTo(0, 0); window.scrollTo(0, 0); }
    else router.push(href ?? "/career");
  });
  const count = (n: number, one: string, many: string) => ({ n, label: n === 1 ? one : many });
  const facts = [count(back.work, "thing done on the job", "things done on the job"), count(back.talks, "conversation logged", "conversations logged"), count(back.learned, "course or book finished", "courses and books finished"), count(back.steps, "goal step finished", "goal steps finished"), count(back.finished, "goal finished, all time", "goals finished, all time")].filter((f) => f.n > 0);

  return (
    <div className="page-pad stack stack--lg" style={{ "--section": "light-dark(#0B7A66, #5FD0B8)" } as React.CSSProperties}>
      <div className="stack" style={{ gap: 8 }}>
        <p className="muted">Step {step} of 3{p.done ? ". You finished this plan, and you can still change it" : ""}</p>
        <div className="meter"><i style={{ width: `${(step / 3) * 100}%` }} /></div>
      </div>

      {step === 1 && (
        <>
          <h2 className="sec-title">Look back</h2>
          {facts.length > 0 ? <div className="plain-card">{facts.map((f) => <div key={f.label} className="line"><span className="line-main">{f.label[0].toUpperCase() + f.label.slice(1)}</span><span className="line-num">{f.n}</span></div>)}</div>
            : <p className="muted">You haven’t logged anything in the last 12 months, so this part is from memory.</p>}
          {back.wins.length > 0 && <section className="stack"><h2 className="sec-title">Worth remembering</h2><div className="plain-card">{back.wins.map((w) => <div key={w.id} className="line"><span className="line-main"><b>{w.title}</b><small>{by(w.date)}</small></span></div>)}</div></section>}
          <label className="field-lg field-lg--sm">What are you proudest of?<textarea rows={4} maxLength={4000} placeholder="One or two things" value={p.proud} onChange={(e) => setP({ ...p, proud: e.target.value })} /></label>
          <label className="field-lg field-lg--sm">What will you stop, or do less of?<textarea rows={4} maxLength={4000} placeholder="This makes room for the new goals" value={p.stop} onChange={(e) => setP({ ...p, stop: e.target.value })} /></label>
        </>
      )}
      {step === 2 && (
        <>
          <div><h2 className="sec-title">Choose your goals for {year}</h2><p className="muted">Three or fewer is best.</p></div>
          {goals.length > 0 && (
            <div className="plain-card">{goals.map((g) => (
              <label key={g.id} className="line"><span className="line-main"><b>{g.title}</b><small>{[g.status === "paused" ? "Paused now" : "", g.target_date ? `By ${by(g.target_date)}` : ""].filter(Boolean).join(", ") || "No date"}</small></span>
                <input type="checkbox" checked={p.focus.includes(g.id)} onChange={(e) => setP({ ...p, focus: e.target.checked ? [...p.focus, g.id] : p.focus.filter((x) => x !== g.id) })} /></label>
            ))}</div>
          )}
          {picked.length > 3 && <p className="err" role="status">That’s {picked.length} goals. Consider pausing {picked.length - 3}.</p>}
          {dropped.length > 0 && <p className="muted" role="status">When you finish, {dropped.map((g) => `“${g.title}”`).join(" and ")} will be paused, not deleted.</p>}
          <button type="button" className="btn2" disabled={busy} onClick={() => go("leave", "/career/goals/new")}>Add a goal</button>
        </>
      )}
      {step === 3 && (
        <>
          <div><h2 className="sec-title">Set first steps</h2><p className="muted">Give each goal something on the job, someone to learn from, and something to learn.</p></div>
          {picked.length === 0 && <p>Go back and choose at least one goal first.</p>}
          {picked.map((g) => (
            <section key={g.id} className="stack" style={{ gap: 8 }}>
              <h3 style={{ fontSize: 17, fontWeight: 600 }}>{g.title}</h3>
              <div className="plain-card">{STEP_KINDS.map((k) => {
                const s = steps.find((x) => x.goal_id === g.id && x.kind === k.kind && !x.completed);
                return <div key={k.kind} className="line"><span className="line-main"><b>{k.label}</b><small>{s ? s.title : k.hint}</small></span>{!s && <button type="button" className="text-btn" aria-label={`Add a step: ${k.label}`} disabled={busy} onClick={() => go("leave", `/career/goals/${g.id}`)}>Add</button>}</div>;
              })}</div>
            </section>
          ))}
        </>
      )}

      {err && <p className="err" role="alert">{err}</p>}
      <div className="two-up">
        {step > 1 ? <button type="button" className="btn2" disabled={busy} onClick={() => go(step - 1)}>Back</button> : <Link className="btn2" href="/career">Later</Link>}
        <button type="button" className="btn2 btn2--primary" disabled={busy || (step === 3 && !picked.length)} onClick={() => go(step < 3 ? step + 1 : "finish")}>{busy ? "Saving…" : step < 3 ? "Next" : p.done ? "Save plan" : "Finish"}</button>
      </div>
    </div>
  );
}
