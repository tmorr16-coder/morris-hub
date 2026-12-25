"use client";

// The parents' side of the child's own path: where he is, how solid it is,
// what comes next, and a way to move him if the starting place is off.

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Cell } from "@/components/ios";
import { setPathPlace } from "../_lib/path-actions";
import { aheadText, DAYS_TO_MASTER, type PathSummary } from "../_lib/path/mastery";
import type { PathSubject } from "../_lib/path/types";

const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const plain: React.CSSProperties = { color: "var(--ios-tint)", fontWeight: 600, fontSize: 15, minHeight: 44 };

export default function PathPanel({ childId, first, gradeLabel, path, kidHref, canEdit }: {
  childId: string; first: string; gradeLabel: string | null; path: PathSummary[]; kidHref: string; canEdit: boolean;
}) {
  const router = useRouter();
  const [openList, setOpenList] = useState<PathSubject | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moving, start] = useTransition();
  function place(p: PathSummary, skill: string | null, title: string) {
    const ask = skill === null
      ? `Find a new starting place in ${p.label.toLowerCase()}? ${first} will answer a few questions next time, and what is marked solid now is cleared. The record of past practice stays.`
      : `Move ${first} to “${title}”? Everything before it counts as solid and will be checked again over the next two weeks. Anything after it will be learned again.`;
    if (!window.confirm(ask)) return;
    setError(null);
    start(async () => {
      const r = await setPathPlace(childId, p.subject, skill).catch(() => ({ error: "offline" }));
      if (r.error) setError("That didn't save. Try again."); else { setOpenList(null); router.refresh(); }
    });
  }
  return (
    <div aria-busy={moving}>
      <p className="ios-group-footer ios-footnote" style={{ marginTop: 0 }}>
        One short set a day in each subject, separate from what school sends home. {first} moves up after strong work on two different days, and finished skills come back later to make sure they stick.
      </p>
      {error && <p role="alert" className="ios-group-footer ios-footnote" style={{ color: "var(--ios-red)" }}>{error}</p>}
      {path.map((p) => (
        <section key={p.subject} aria-label={p.label} className="ios-list" style={{ margin: "0 var(--ios-gutter) 14px" }}>
          <div style={{ padding: "14px 16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{p.label}</h3>
              <span className="ios-caption" style={{ color: "var(--ios-label-2)" }}>{p.solid} of {p.total} solid</span>
            </div>
            <div role="progressbar" aria-label={`${p.label} skills solid`} aria-valuemin={0} aria-valuemax={p.total} aria-valuenow={p.solid} style={{ height: 8, borderRadius: 4, background: "var(--ios-fill)", overflow: "hidden", margin: "10px 0" }}>
              <div style={{ width: `${(p.solid / p.total) * 100}%`, height: "100%", background: "var(--ios-green)" }} />
            </div>
            {!p.started ? (
              <p className="ios-subhead" style={{ margin: 0, color: "var(--ios-label-2)" }}>Not started. The first time, {first} answers a few questions, beginning with the easiest, to find the right place.</p>
            ) : (
              <>
                <p className="ios-subhead" style={{ margin: 0, fontWeight: 600 }}>{aheadText(p.grade, gradeLabel)}</p>
                {p.current && (
                  <p className="ios-subhead" style={{ margin: "4px 0 0", color: "var(--ios-label-2)" }}>
                    Now: {p.current.title}, {p.current.strongDays} of {DAYS_TO_MASTER} strong days.{p.nextUp.length > 0 && ` Next: ${p.nextUp.join(", then ")}.`}
                  </p>
                )}
                {p.current && p.current.hardSets >= 2 && (
                  <p className="ios-subhead" style={{ margin: "8px 0 0", padding: "10px 12px", borderRadius: 10, background: "var(--ios-fill)" }}>
                    <strong>{p.current.title}</strong> has been hard {p.current.hardSets} times in a row. Sit with {first} for the next set, or move back one skill below.
                  </p>
                )}
              </>
            )}
          </div>
          {p.recent.slice(0, 3).map((r, i) => (
            <Cell key={i} chevron={false} title={r.title} subtitle={`${day(r.on)}${r.seconds ? `, ${Math.max(1, Math.round(r.seconds / 60))} min` : ""}`} trailing={<span style={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{r.right} of {r.total} first try</span>} />
          ))}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0 20px", padding: "4px 16px 8px" }}>
            <button type="button" className="ios-btn--plain" aria-expanded={openList === p.subject} style={plain} onClick={() => setOpenList((v) => (v === p.subject ? null : p.subject))}>{openList === p.subject ? "Hide skills" : "See every skill"}</button>
            {canEdit && p.started && <button type="button" className="ios-btn--plain" disabled={moving} style={plain} onClick={() => place(p, null, "")}>Find a new starting place</button>}
          </div>
          {openList === p.subject && [1, 2, 3, 4].map((g) => (
            <div key={g}>
              <h4 style={{ margin: 0, padding: "12px 16px 4px", fontSize: 14, fontWeight: 600, color: "var(--ios-label-2)" }}>Usually grade {g}</h4>
              {p.skills.filter((k) => k.grade === g).map((k) => (
                <Cell key={k.id} chevron={false} title={k.title}
                  subtitle={k.state === "solid" ? (k.via === "practice" ? `Solid since ${k.solidOn ? day(k.solidOn) : "earlier"}` : k.via === "check" ? "Skipped by the starting check" : "Skipped by a parent") : k.state === "current" ? "Working on this now" : undefined}
                  trailing={k.state === "current" && p.started ? <span style={{ color: "var(--ios-green)", fontWeight: 600 }}>Now</span>
                    : canEdit ? <button type="button" className="ios-btn--plain" disabled={moving} aria-label={`Start at ${k.title}`} style={plain} onClick={() => place(p, k.id, k.title)}>Start here</button> : undefined} />
              ))}
            </div>
          ))}
        </section>
      ))}
      <div style={{ margin: "0 var(--ios-gutter)" }}><Link href={kidHref} className="ios-btn--plain" style={{ ...plain, display: "inline-flex", alignItems: "center" }}>Open {first}&rsquo;s screen</Link></div>
    </div>
  );
}
