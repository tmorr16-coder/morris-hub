"use client";

import { useMemo, useState } from "react";
import { Cell } from "@/components/ios";
import { fromKey, linkPassages, overlaps, parsePassage, passageLabel, type Passage } from "@/lib/scripture";

export interface SermonRow { id: string; title: string; speaker: string; church: string; preached_on: string; passages: string[]; notes: string; action: string }

const list = (s: SermonRow) => s.passages.map(fromKey).filter((p): p is Passage => !!p);
const when = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export default function SermonList({ sermons }: { sermons: SermonRow[] }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return sermons;
    // "rom 8 28" finds a sermon on Romans 8:18-30, and one that only mentions it.
    const p = parsePassage(t);
    return sermons.filter((s) =>
      [s.title, s.speaker, s.church, s.notes, s.action, ...list(s).map(passageLabel)].join(" ").toLowerCase().includes(t)
      || (p && [...list(s), ...linkPassages(s.notes).flatMap((x) => x.passage ?? [])].some((x) => overlaps(p, x))));
  }, [q, sermons]);

  if (!sermons.length) return <p className="ios-subhead" style={{ color: "var(--ios-label-2)" }}>No sermons yet. Start your first notes above.</p>;
  return (
    <>
      <input className="field" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search sermons" placeholder="Speaker, topic or verse" />
      {shown.length ? (
        <div className="ios-list list-2" style={{ margin: 0 }}>
          {shown.map((s) => (
            <Cell key={s.id} href={`/bible/sermons/${s.id}`} title={s.title || list(s).map(passageLabel).join("; ") || "Untitled sermon"}
              subtitle={[s.speaker, when(s.preached_on), s.title ? list(s).slice(0, 3).map(passageLabel).join("; ") : ""].filter(Boolean).join(", ")} />
          ))}
        </div>
      ) : <p className="ios-subhead">No sermon mentions “{q}”.</p>}
    </>
  );
}
