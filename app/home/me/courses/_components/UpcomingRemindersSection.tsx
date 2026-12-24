"use client";

import { useState } from "react";

interface Reminder {
  id: string;
  type: string;
  title: string;
  due_date: string;
  is_completed: boolean;
  courses: { name: string; color_tag: string };
}

export default function UpcomingRemindersSection({ reminders: initialReminders }: { reminders: Reminder[] }) {
  const [reminders, setReminders] = useState(initialReminders);
  const [completing, setCompleting] = useState<string | null>(null);
  const [err, setErr] = useState("");

  const handleMarkComplete = async (id: string) => {
    setCompleting(id); setErr("");
    try {
      const res = await fetch(`/api/student-support/reminders/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_completed: true }),
      });
      if (!res.ok) throw new Error();
      setReminders((l) => l.filter((r) => r.id !== id));
    } catch {
      setErr("That didn’t save. Try again.");
    } finally {
      setCompleting(null);
    }
  };

  const today = new Date().toLocaleDateString("en-CA");
  const label = (d: string) => {
    const n = Math.round((Date.parse(`${d}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
    return n < 0 ? `${-n} day${n === -1 ? "" : "s"} late` : n === 0 ? "Due today" : n === 1 ? "Due tomorrow" : `Due ${new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}`;
  };

  return (
    <section className="stack">
      <h2 className="sec-title">Due next</h2>
      {err && <p className="err" role="alert">{err}</p>}
      {reminders.length === 0 ? <p className="muted">Nothing due.</p> : (
        <div className="plain-card">{reminders.map((r) => {
          const d = r.due_date.slice(0, 10);
          return <div key={r.id} className="line"><span className="line-main"><b>{r.title}</b><small style={d < today ? { color: "var(--danger)" } : undefined}>{[label(d), r.courses?.name].filter(Boolean).join(", ")}</small></span><button type="button" className="btn2 btn2--sm" disabled={completing === r.id} aria-label={`Done: ${r.title}`} onClick={() => handleMarkComplete(r.id)}>Done</button></div>;
        })}</div>
      )}
    </section>
  );
}
