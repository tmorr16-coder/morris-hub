"use client";

// Notes for one sermon. Scriptures are their own list, not text in a box, so
// adding one can never overwrite another and a mistake is one tap to undo.
//
// Every change is written to this device first and to the account a moment
// later. A sanctuary is a bad place to depend on a signal.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fromKey, linkPassages, parsePassages, passageHref, passageKey, passageLabel, type Passage } from "@/lib/scripture";
import { PassageList, PassageText } from "@/components/scripture/PassageCard";
import { rememberPassages } from "@/components/scripture/ScriptureFinder";
import { passageText } from "@/lib/scripture-text";
import { deleteSermon, saveSermon, type SermonInput } from "../actions";

const draftKey = (id: string | null) => `sermon-draft:${id ?? "new"}`;
const isEmpty = (s: SermonInput) => !s.title.trim() && !s.notes.trim() && !s.action.trim() && !s.passages.length;
type Status = "saved" | "saving" | "device" | "idle";
const STATUS: Record<Status, string> = { saved: "Saved", saving: "Saving…", device: "Saved on this device. We’ll try again", idle: "" };

export default function SermonEditor({ id: firstId, initial, startEditing = false }: { id: string | null; initial: SermonInput; startEditing?: boolean }) {
  const router = useRouter();
  const [s, setS] = useState<SermonInput>(initial);
  const [editing, setEditing] = useState(startEditing);
  const [status, setStatus] = useState<Status>("idle");
  const [adding, setAdding] = useState("");
  const [addErr, setAddErr] = useState("");
  const [look, setLook] = useState("");
  const [undo, setUndo] = useState<{ label: string; passages: string[] } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const id = useRef(firstId);
  const latest = useRef(initial);
  const busy = useRef(false);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notesBox = useRef<HTMLTextAreaElement>(null);

  const flush = useCallback(async function run(): Promise<void> {
    if (busy.current || !dirty.current || isEmpty(latest.current)) return;
    busy.current = true; dirty.current = false; setStatus("saving");
    const from = draftKey(id.current);
    let r: { id?: string; error?: string };
    try { r = await saveSermon(id.current, latest.current); } catch { r = { error: "offline" }; }
    busy.current = false;
    if (r.id) {
      if (!id.current) { id.current = r.id; window.history.replaceState(null, "", `/bible/sermons/${r.id}`); }
      if (!dirty.current) { try { localStorage.removeItem(from); } catch { /* nothing kept */ } setStatus("saved"); }
      else timer.current = setTimeout(run, 800);
    } else {
      dirty.current = true; setStatus("device");
      timer.current = setTimeout(run, 15_000);
    }
  }, []);

  const change = useCallback((patch: Partial<SermonInput>) => {
    const nextS = { ...latest.current, ...patch };
    latest.current = nextS; dirty.current = true; setS(nextS);
    try { localStorage.setItem(draftKey(id.current), JSON.stringify(nextS)); } catch { /* storage off */ }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 1000);
  }, [flush]);

  // Pick up anything that never reached the account last time.
  /* eslint-disable react-hooks/set-state-in-effect -- storage can only be read after mount */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftKey(firstId));
      // A new sermon that already names its passages is a fresh start, not the old draft.
      if (raw && (firstId || !initial.passages.length)) {
        const d = JSON.parse(raw) as SermonInput;
        if (d && Array.isArray(d.passages) && typeof d.notes === "string") change({ ...initial, ...d });
      }
    } catch { /* unreadable draft */ }
    const leave = () => { void flush(); };
    document.addEventListener("visibilitychange", leave);
    return () => { document.removeEventListener("visibilitychange", leave); if (timer.current) clearTimeout(timer.current); void flush(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for this sermon
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const passages = useMemo(() => s.passages.map(fromKey).filter((p): p is Passage => !!p), [s.passages]);
  const mentioned = useMemo(() => {
    const seen = new Set(s.passages);
    return linkPassages(s.notes).flatMap((x) => (x.passage ? [x.passage] : [])).filter((p) => { const k = passageKey(p); if (seen.has(k)) return false; seen.add(k); return true; });
  }, [s.notes, s.passages]);
  const looked = useMemo(() => { const r = parsePassages(look); return r.found.length && !r.unknown.length ? r.found : []; }, [look]);

  const addPassages = (l: Passage[]) => { change({ passages: [...new Set([...latest.current.passages, ...l.map(passageKey)])] }); rememberPassages(l); };
  function commit() {
    if (!adding.trim()) return;
    const { found, unknown } = parsePassages(adding);
    if (found.length) addPassages(found);
    setAdding(unknown.join(", "));
    setAddErr(unknown.length ? `I don’t recognize “${unknown.join(", ")}”. Try something like “rom 8 28”.` : "");
  }
  function remove(p: Passage) {
    setUndo({ label: passageLabel(p), passages: latest.current.passages });
    change({ passages: latest.current.passages.filter((k) => k !== passageKey(p)) });
  }
  async function insert(l: Passage[], withWords: boolean) {
    const lines = await Promise.all(l.map(async (p) => {
      const t = withWords ? await passageText(p).catch(() => "") : "";
      return passageLabel(p) + (t ? ` “${t}”` : "");
    }));
    const box = notesBox.current, n = latest.current.notes, at = box?.selectionStart ?? n.length;
    const before = n.slice(0, at), sep = before && !/\s$/.test(before) ? (withWords ? "\n" : " ") : "";
    change({ notes: before + sep + lines.join(withWords ? "\n" : "; ") + (withWords ? "\n" : " ") + n.slice(at) });
    setLook("");
  }

  async function done() { commit(); setEditing(false); await flush(); }
  async function del() {
    if (timer.current) clearTimeout(timer.current);
    dirty.current = false;
    if (id.current) { const r = await deleteSermon(id.current); if (r.error) { setConfirming(false); setAddErr(r.error); return; } }
    try { localStorage.removeItem(draftKey(id.current)); } catch { /* nothing kept */ }
    router.push("/bible/sermons");
  }

  const when = new Date(`${s.preached_on}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  const text = (k: "title" | "speaker" | "church" | "preached_on" | "action" | "link", label: string, placeholder = "", type = "text") => (
    <label className="field-lg field-lg--sm"><span>{label}</span><input type={type} value={s[k]} placeholder={placeholder} onChange={(e) => change({ [k]: e.target.value })} /></label>
  );

  if (!editing) return (
    <div className="ios-scroll">
      <div className="page-pad stack under-back">
        <div>
          <h1 className="ios-large-title">{s.title || "Untitled sermon"}</h1>
          <p className="ios-subhead" style={{ color: "var(--ios-label-2)", marginTop: 4 }}>{[s.speaker, s.church, when].filter(Boolean).join(", ")}</p>
        </div>
        {passages.length > 0 && <section className="stack"><h2 className="sec-title">{passages.length > 1 ? "Scriptures" : "Scripture"}</h2><PassageList passages={passages} />
          <Link className="btn2" href={`/bible/search?tab=ask&p=${s.passages.join(",")}`}>{passages.length > 1 ? "Research these together" : "Research this passage"}</Link></section>}
        {s.notes ? (
          <div className="scripture" style={{ whiteSpace: "pre-wrap", fontSize: 18 }}>
            {linkPassages(s.notes).map((x, i) => (x.passage ? <Link key={i} href={passageHref(x.passage)} className="ref-link">{x.text}</Link> : <span key={i}>{x.text}</span>))}
          </div>
        ) : <p className="ios-subhead" style={{ color: "var(--ios-label-2)" }}>No notes yet.</p>}
        {s.action && <div className="hero hero--bible"><p>What I’ll do</p><strong>{s.action}</strong></div>}
        {s.link && <a className="btn2" href={s.link} target="_blank" rel="noopener noreferrer">Watch or listen again</a>}
        <button type="button" className="btn2 btn2--primary" onClick={() => setEditing(true)}>Edit notes</button>
        {confirming ? (
          <div className="ios-list stack" style={{ margin: 0, padding: 16 }} role="alertdialog" aria-label="Delete these notes?">
            <span className="ios-headline">Delete these notes?</span>
            <div className="two-up"><button type="button" className="btn2" onClick={() => setConfirming(false)}>Keep them</button><button type="button" className="btn2 btn2--danger" onClick={del}>Delete</button></div>
          </div>
        ) : <button type="button" className="text-btn text-btn--danger" onClick={() => setConfirming(true)}>Delete</button>}
        {addErr && <p role="alert" className="err">{addErr}</p>}
      </div>
    </div>
  );

  return (
    <>
      <div className="ios-scroll">
        <div className="page-pad stack under-back">
          <div style={{ textAlign: "right", minHeight: 18 }}><span className="ios-footnote" style={{ color: "var(--ios-label-2)" }} aria-live="polite">{STATUS[status]}</span></div>
<div className="cols cols--notes"><div className="col">
          <form className="inline-form" onSubmit={(e) => { e.preventDefault(); commit(); }}>
            <label className="field-lg"><span>Scriptures</span>
              <input value={adding} onChange={(e) => { setAdding(e.target.value); setAddErr(""); }} onBlur={commit} autoFocus={!passages.length} autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="luke 15 11-24, rom 5 8" />
            </label>
            <button type="submit" className="btn2 btn2--primary">Add</button>
          </form>
          {addErr && <p role="alert" className="err">{addErr}</p>}
          <PassageList passages={passages} onRemove={remove} />
          {undo && <div className="row-between" role="status"><span className="ios-subhead">{undo.label} removed</span><button type="button" className="text-btn" onClick={() => { change({ passages: undo.passages }); setUndo(null); }}>Undo</button></div>}
</div><div className="col">
          {text("title", "Sermon title", "What was it called?")}
          <label className="field-lg field-lg--sm"><span>Notes</span>
            <textarea ref={notesBox} autoFocus={passages.length > 0} value={s.notes} onChange={(e) => change({ notes: e.target.value })} rows={9} className="scripture" placeholder="Start typing. References like Romans 8:28 become links." />
          </label>
          {mentioned.length > 0 && <section className="stack"><h2 className="sec-title">Also in your notes</h2><div className="chip-row">{mentioned.map((p) => <Link key={passageKey(p)} className="ios-chip" href={passageHref(p)}>{passageLabel(p)}</Link>)}</div></section>}
          {text("action", "What I’ll do about it", "One thing for this week")}
          <details><summary className="text-btn text-btn--start">Speaker, church and date</summary><div className="stack" style={{ paddingTop: 12 }}>{text("speaker", "Speaker")}{text("church", "Church")}{text("preached_on", "Date", "", "date")}{text("link", "Link to the video or audio", "https://", "url")}</div></details>
</div></div>
        </div>
      </div>
      <div className="dock-bar">
        {looked.length > 0 && (
          <div className="stack">
            <div className="ios-list" style={{ margin: 0, padding: "12px 14px", maxHeight: 150, overflowY: "auto" }}>{looked.map((p) => <p key={passageKey(p)}><b>{passageLabel(p)}</b><br /><PassageText passage={p} /></p>)}</div>
            <button type="button" className="btn2 btn2--primary" onClick={() => { addPassages(looked); setLook(""); }}>Add to this sermon’s scriptures</button>
            <div className="two-up"><button type="button" className="btn2" onClick={() => insert(looked, false)}>Reference in notes</button><button type="button" className="btn2" onClick={() => insert(looked, true)}>Words in notes</button></div>
          </div>
        )}
        <div className="inline-form"><input className="field" value={look} onChange={(e) => setLook(e.target.value)} aria-label="Look up a verse" autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="Look up a verse: rom 8 28" /><button type="button" className="btn2 btn2--primary" onClick={done}>Done</button></div>
      </div>
    </>
  );
}
