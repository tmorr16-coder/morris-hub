"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { LargeTitle } from "@/components/ios";
import type { ChildWorkspaceData, ChildActivity, ChildHealthNote } from "../_lib/children";
import AddActivityForm from "./AddActivityForm";
import AddHealthNoteForm from "./AddHealthNoteForm";

const day = (d: string) => new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export default function TeenWorkspace({ data, viewerUserId }: { data: ChildWorkspaceData; viewerUserId: string }) {
  const [activities, setActivities] = useState<ChildActivity[]>(data.activities);
  const [healthNotes, setHealthNotes] = useState<ChildHealthNote[]>(data.healthNotes);
  const [err, setErr] = useState("");
  const db = createClient() as any;
  const notes = healthNotes.filter((h) => !h.resolved);

  async function toggle(a: ChildActivity) {
    const put = (completed: boolean) => setActivities((prev) => prev.map((x) => (x.id === a.id ? { ...x, completed } : x)));
    setErr(""); put(!a.completed);
    const { error } = await db.schema("hub").from("child_activities").update({ completed: !a.completed }).eq("id", a.id);
    if (error) { put(a.completed); setErr("That didn’t save. Try again."); }
  }
  async function resolveNote(id: string) {
    setErr(""); setHealthNotes((prev) => prev.map((h) => (h.id === id ? { ...h, resolved: true } : h)));
    const { error } = await db.schema("hub").from("child_health_notes").update({ resolved: true }).eq("id", id);
    if (error) { setHealthNotes((prev) => prev.map((h) => (h.id === id ? { ...h, resolved: false } : h))); setErr("That didn’t save. Try again."); }
  }

  const list = (items: ChildActivity[], none: string) => items.length === 0 ? <p className="muted">{none}</p> : (
    <div className="plain-card">
      {[...items].sort((a, b) => Number(a.completed) - Number(b.completed) || (a.dueAt ?? "9").localeCompare(b.dueAt ?? "9")).map((a) => (
        <label key={a.id} className="line"><input type="checkbox" checked={a.completed} onChange={() => toggle(a)} /><span className="line-main"><span style={{ fontWeight: a.completed ? 400 : 600, color: a.completed ? "var(--ios-label-2)" : undefined }}>{a.title}</span>{a.dueAt && <small>{day(a.dueAt)}</small>}</span></label>
      ))}
    </div>
  );

  return (
    <>
      <LargeTitle title={data.name} />
      <div className="page-pad stack stack--lg">
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cols"><div className="col"><section className="stack">
          <h2 className="sec-title">School</h2>
          {list(activities.filter((a) => a.category === "school"), "No assignments yet.")}
          <AddActivityForm childId={data.childId} viewerUserId={viewerUserId} defaultCategory="school" onAdded={(a) => setActivities((prev) => [...prev, a])} />
        </section>
        <section className="stack">
          <h2 className="sec-title">Activities</h2>
          {list(activities.filter((a) => a.category !== "school"), "No practices, games or events yet.")}
          <AddActivityForm childId={data.childId} viewerUserId={viewerUserId} defaultCategory="sports" onAdded={(a) => setActivities((prev) => [...prev, a])} />
        </section></div>
        <div className="col"><section className="stack">
          <h2 className="sec-title">For the next doctor visit</h2>
          {notes.length === 0 ? <p className="muted">Write down questions as they come up.</p> : (
            <div className="plain-card">{notes.map((h) => <div key={h.id} className="line"><span className="line-main"><b>{h.note}</b>{h.targetVisitDate && <small>{day(h.targetVisitDate)}</small>}</span><button type="button" className="text-btn" aria-label={`Done: ${h.note}`} onClick={() => resolveNote(h.id)}>Done</button></div>)}</div>
          )}
          <AddHealthNoteForm childId={data.childId} viewerUserId={viewerUserId} onAdded={(h) => setHealthNotes((prev) => [...prev, h])} />
        </section></div></div>
      </div>
    </>
  );
}
