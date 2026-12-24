"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import type { Story } from "@/lib/news-sections";
import { toggleSaved } from "../actions";

export function StoryCard({ story, lead = false, saved: first }: { story: Story; lead?: boolean; saved: boolean }) {
  const [saved, setSaved] = useState(first);
  const [err, setErr] = useState("");
  const [busy, start] = useTransition();
  const ask = `What should I understand about this story: ${story.headline} (${story.url})`;
  return (
    <article className={`story${lead ? " story--lead" : ""}`}>
      <a href={story.url} target="_blank" rel="noopener noreferrer">{story.headline}</a>
      <span className="ios-subhead" style={{ color: "var(--ios-label-2)", fontSize: 14 }}>{[story.source, story.when].filter(Boolean).join(", ")}</span>
      {story.summary && <p>{story.summary}</p>}
      <div style={{ display: "flex", gap: 20 }}>
        <button type="button" className="text-btn" aria-pressed={saved} disabled={busy} onClick={() => start(async () => {
          setErr(""); setSaved(!saved);
          const r = await toggleSaved(story, !saved);
          if (r.error) { setSaved(saved); setErr(r.error); }
        })}>{saved ? "Saved" : "Save"}</button>
        <Link className="text-btn" href={`/home/ask/compare?q=${encodeURIComponent(ask)}`}>Ask the panel</Link>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
    </article>
  );
}
