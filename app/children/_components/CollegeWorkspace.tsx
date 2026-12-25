"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { LargeTitle } from "@/components/ios";
import type { ChildWorkspaceData, ChildHealthNote } from "../_lib/children";
import AddHealthNoteForm from "./AddHealthNoteForm";

const day = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export default function CollegeWorkspace({ data, viewerUserId }: { data: ChildWorkspaceData; viewerUserId: string }) {
  const [healthNotes, setHealthNotes] = useState<ChildHealthNote[]>(data.healthNotes);
  const [err, setErr] = useState("");
  const db = createClient() as any;
  const courses = data.academicsSummary?.courses ?? [], due = data.academicsSummary?.upcomingAssignments ?? [];
  const notes = healthNotes.filter((h) => !h.resolved);

  async function resolveNote(id: string) {
    setErr(""); setHealthNotes((prev) => prev.map((h) => (h.id === id ? { ...h, resolved: true } : h)));
    const { error } = await db.schema("hub").from("child_health_notes").update({ resolved: true }).eq("id", id);
    if (error) { setHealthNotes((prev) => prev.map((h) => (h.id === id ? { ...h, resolved: false } : h))); setErr("That didn’t save. Try again."); }
  }

  return (
    <>
      <LargeTitle title={data.name} />
      <div className="page-pad stack stack--lg">
        {err && <p className="err" role="alert">{err}</p>}
        <div className="cols"><div className="col"><section className="stack">
          <h2 className="sec-title">Coming up</h2>
          {due.length === 0 ? <p className="muted">{courses.length ? "Nothing due in the shared courses." : `Nothing shared yet. ${data.name} can share a course with you from Courses.`}</p>
            : <div className="plain-card">{due.map((a) => <div key={a.id} className="line"><span className="line-main"><b>{a.title}</b></span><span className="muted">{day(a.dueDate)}</span></div>)}</div>}
        </section>
        {courses.length > 0 && <section className="stack"><h2 className="sec-title">Courses</h2><div className="plain-card">{courses.map((c) => <div key={c.id} className="line"><span className="line-main"><b>{c.name}</b>{c.instructor && <small>{c.instructor}</small>}</span></div>)}</div></section>}</div>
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
