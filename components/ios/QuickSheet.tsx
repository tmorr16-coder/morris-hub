"use client";

// Quick — one box and the few places reached for most, from every screen.
// Type a verse and it opens; type anything else and it can go to Morris, the
// panel or the news.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { CaptureType } from "./CaptureSheet";
import { MicIcon } from "./icons";
import { parsePassages, passageHref, passageKey, passageLabel } from "@/lib/scripture";
import { PassageList, PassageText } from "@/components/scripture/PassageCard";
import { notesHref, rememberPassages } from "@/components/scripture/ScriptureFinder";

interface Pin { id: number; title: string }

export function QuickSheet({ onClose, onAdd, onSpeak }: { onClose: () => void; onAdd: (type: CaptureType) => void; onSpeak: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [pins, setPins] = useState<Pin[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const passages = useMemo(() => { const r = parsePassages(q); return r.found.length && !r.unknown.length ? r.found : []; }, [q]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      if (e.key !== "Tab" || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>("a[href],button,input")];
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); before?.focus?.(); };
  }, [onClose]);

  useEffect(() => {
    const ctl = new AbortController();
    fetch("/api/ask/compare/threads", { signal: ctl.signal }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      const list = (d?.threads ?? []) as { id: number; pinned?: boolean; turns?: { q: string }[] }[];
      setPins(list.filter((t) => t.pinned && t.turns?.length).slice(0, 4).map((t) => ({ id: t.id, title: t.turns![0].q })));
    }).catch(() => { /* pins are a shortcut; without them the sheet still works */ });
    return () => ctl.abort();
  }, []);

  const go = (href: string) => { onClose(); router.push(href); };
  const t = q.trim(), e = encodeURIComponent(t);

  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (passages.length > 1) return;
    if (passages.length === 1) { rememberPassages(passages); go(passageHref(passages[0])); }
    else if (t) go(`/home/ask?q=${e}`);
  }

  return (
    <>
      <div className="ios-sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <div ref={box} className="ios-sheet stack" role="dialog" aria-modal="true" aria-label="Quick">
        <div className="ios-grabber" />
        <form onSubmit={submit}>
          <input className="field field--big" autoFocus value={q} onChange={(ev) => setQ(ev.target.value)} aria-label="Ask, or find a verse" placeholder="Ask, or type a verse" autoComplete="off" enterKeyHint="go" />
        </form>

        {passages.length > 0 ? (
          <>
            {passages.length === 1 && passages[0].v
              ? <div className="ios-list" style={{ margin: 0, padding: "14px 16px", maxHeight: 220, overflowY: "auto" }}><b>{passageLabel(passages[0])}</b><br /><PassageText passage={passages[0]} /></div>
              : passages.length > 1 && <div onClick={onClose}><PassageList passages={passages} /></div>}
            <div className="two-up">
              {passages.length === 1 && <button type="button" className="btn2 btn2--primary" onClick={() => { rememberPassages(passages); go(passageHref(passages[0])); }}>Open chapter</button>}
              <button type="button" className="btn2" key={passages.map(passageKey).join()} onClick={() => go(notesHref(passages))}>Take notes</button>
            </div>
          </>
        ) : t ? (
          <>
            <button type="button" className="btn2 btn2--primary" onClick={() => go(`/home/ask?q=${e}`)}>Ask Morris</button>
            <div className="two-up">
              <button type="button" className="btn2" onClick={() => go(`/home/family/calendar?add=${e}`)}>Add to calendar</button>
              <button type="button" className="btn2" onClick={() => go(`/home/ask/compare?q=${e}`)}>Ask the panel</button>
              <button type="button" className="btn2" onClick={() => go(`/news?q=${e}`)}>Search the news</button>
            </div>
          </>
        ) : (
          <>
            <button type="button" className="btn2 btn2--primary" onClick={onSpeak} style={{ gap: 8, minHeight: 56 }}><MicIcon aria-hidden style={{ width: 22, height: 22 }} />Speak to add anything</button>
            <div className="two-up">
              <Link className="tile tile--panel" href="/home/ask/compare" onClick={onClose}><b>Panel</b><span>Ask several AIs at once</span></Link>
              <Link className="tile tile--news" href="/news" onClick={onClose}><b>News</b><span>Today’s stories</span></Link>
              <Link className="tile tile--bible" href="/bible/dashboard" onClick={onClose}><b>Scripture</b><span>Find a passage</span></Link>
              <Link className="tile tile--bible" href="/bible/sermons/new" onClick={onClose}><b>Sermon notes</b><span>Start new notes</span></Link>
            </div>
            {pins.length > 0 && (
              <section className="stack"><h2 className="sec-title">Pinned answers</h2>
                <div className="ios-list" style={{ margin: 0 }}>{pins.map((p) => <Link key={p.id} className="ios-cell" href={`/home/ask/compare?thread=${p.id}`} onClick={onClose}><span className="ios-cell-body"><span className="ios-cell-title">{p.title}</span></span></Link>)}</div>
              </section>
            )}
            <section className="stack"><h2 className="sec-title">Add something</h2>
              <div className="chip-row">
                <button type="button" className="ios-chip" onClick={() => go("/home/family/calendar?add=")}>Event or date</button>
                <button type="button" className="ios-chip" onClick={() => onAdd("reminder")}>Reminder</button>
                <button type="button" className="ios-chip" onClick={() => onAdd("todo")}>To-do</button>
                <button type="button" className="ios-chip" onClick={() => onAdd("note")}>Note</button>
              </div>
            </section>
          </>
        )}
        <button type="button" className="text-btn" onClick={onClose}>Close</button>
      </div>
    </>
  );
}
