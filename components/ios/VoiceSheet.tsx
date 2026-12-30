"use client";

// Say it, check it, save it. One recording can hold any number of things: they
// come back sorted by where they belong, and nothing is saved until the person
// has seen it.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { fileItems } from "@/app/home/voice-actions";
import { REPEATS } from "@/lib/calendar-items";
import { canRepeat, hasBody, hasDate, hasTime, problem, withDefaults, KIND_INFO, KINDS, MAX_WORDS, MEALS, type VoiceItem, type VoiceKind } from "@/lib/voice-items";
import { MicIcon } from "./icons";

const MAX_SECONDS = 120;
type Step = "starting" | "recording" | "hearing" | "words" | "sorting" | "check" | "saving" | "done";
interface Row { key: number; item: VoiceItem; error: string }
interface Goal { id: string; title: string }

const two = (n: number) => String(n).padStart(2, "0");
const clockNow = () => { const d = new Date(); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function VoiceSheet({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("starting");
  const [seconds, setSeconds] = useState(0);
  const [words, setWords] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [today, setToday] = useState("");
  const [saved, setSaved] = useState<{ name: string; href: string; title: string }[]>([]);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const rec = useRef<{ recorder: MediaRecorder; stream: MediaStream } | null>(null);
  const asked = useRef(0);      // which attempt is current, so an abandoned one can't come back
  const net = useRef<AbortController | null>(null);
  const nextKey = useRef(0);

  const letGo = useCallback(() => {
    asked.current++;
    net.current?.abort();
    const r = rec.current;
    rec.current = null;
    if (!r) return;
    r.recorder.onstop = null;
    if (r.recorder.state !== "inactive") r.recorder.stop();
    r.stream.getTracks().forEach((t) => t.stop());
  }, []);

  const sort = useCallback(async (said: string) => {
    const mine = ++asked.current;
    net.current = new AbortController();
    setError(""); setStep("sorting");
    try {
      const res = await fetch("/api/voice/sort", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: said }), signal: net.current.signal });
      const d = await res.json().catch(() => ({}));
      if (mine !== asked.current) return;
      if (!res.ok) throw new Error(d.error);
      if (!d.items?.length) { setError("We didn’t find anything to add in that. Change the words and try again."); setStep("words"); return; }
      setGoals(d.goals ?? []); setToday(d.today);
      setRows((d.items as VoiceItem[]).map((item) => ({ key: nextKey.current++, item, error: "" })));
      setStep("check");
    } catch (e) {
      if (mine !== asked.current) return;
      setError(e instanceof Error && e.message && !(e instanceof TypeError) ? e.message : "No connection. Your words are still here, so try again.");
      setStep("words");
    }
  }, []);

  const hear = useCallback(async (audio: Blob) => {
    const mine = ++asked.current;
    net.current = new AbortController();
    setStep("hearing");
    try {
      const res = await fetch("/api/voice/transcribe", { method: "POST", headers: { "Content-Type": audio.type || "audio/mp4" }, body: audio, signal: net.current.signal });
      const d = await res.json().catch(() => ({}));
      if (mine !== asked.current) return;
      if (!res.ok) throw new Error(d.error);
      // A second recording adds to what is already there.
      const all = [words.trim(), d.text].filter(Boolean).join(" ").slice(0, MAX_WORDS);
      setWords(all);
      await sort(all);
    } catch (e) {
      if (mine !== asked.current) return;
      setError(e instanceof Error && e.message && !(e instanceof TypeError) ? e.message : "No connection. Try again, or type it.");
      setStep("words");
    }
  }, [sort, words]);

  const hearRef = useRef(hear);
  useEffect(() => { hearRef.current = hear; }, [hear]);

  const record = useCallback(async () => {
    letGo();
    const mine = asked.current;
    setError(""); setSeconds(0); setStep("starting");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("This browser can’t record. Type it instead."); setStep("words"); return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Closed while the browser was asking: turn the microphone straight off.
      if (mine !== asked.current) { stream.getTracks().forEach((t) => t.stop()); return; }
      const type = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find((t) => MediaRecorder.isTypeSupported(t));
      const recorder = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 48_000 });
      const parts: Blob[] = [];
      recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      recorder.onstop = () => {
        rec.current = null;
        stream.getTracks().forEach((t) => t.stop());
        void hearRef.current(new Blob(parts, { type: recorder.mimeType || type || "audio/mp4" }));
      };
      rec.current = { recorder, stream };
      recorder.start();
      setStep("recording");
    } catch (e) {
      if (mine !== asked.current) return;
      const no = e instanceof DOMException && e.name === "NotAllowedError";
      setError(no ? "The microphone is off for this app. Turn it on in your phone’s or browser’s settings, or type it." : "The microphone didn’t start. Try again, or type it.");
      setStep("words");
    }
  }, [letGo]);

  const finish = useCallback(() => { const r = rec.current?.recorder; if (r && r.state !== "inactive") r.stop(); }, []);

  // Opening the sheet is asking to speak, so it starts listening at once.
  useEffect(() => {
    const t = setTimeout(() => void record(), 0);
    return () => { clearTimeout(t); letGo(); };
  }, [record, letGo]);

  useEffect(() => {
    if (step !== "recording") return;
    const from = Date.now();
    const t = setInterval(() => {
      const s = Math.floor((Date.now() - from) / 1000);
      setSeconds(s);
      if (s >= MAX_SECONDS) finish();
    }, 250);
    return () => clearInterval(t);
  }, [step, finish]);

  // Once there is something to lose, only the button closes the sheet.
  const safeToLeave = step !== "check" && step !== "saving" && !(step === "words" && words.trim());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && safeToLeave) return onClose();
      if (e.key !== "Tab" || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>("a[href],button:not(:disabled),input,select,textarea")];
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [safeToLeave, onClose]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    return () => before?.focus?.();
  }, []);
  useEffect(() => { box.current?.querySelector<HTMLElement>("[data-first]")?.focus(); }, [step]);

  const change = (key: number, part: Partial<VoiceItem>) => setRows((l) => l.map((r) => (r.key === key ? { ...r, item: { ...r.item, ...part }, error: "" } : r)));
  function move(row: Row, kind: VoiceKind) {
    const i = { ...row.item, kind };
    // Words swap between the title and the body, so moving a thing never empties it.
    if (hasBody(kind) && !i.text) i.text = i.title;
    if (!hasBody(kind) && !i.title) i.title = i.text.split("\n")[0].slice(0, 120);
    if (kind === "step" && !i.goalId) i.goalId = goals[0]?.id ?? "";
    const full = withDefaults({ ...i, date: i.date || (hasDate(kind) && kind !== "todo" && kind !== "step" ? today : "") }, today, clockNow());
    change(row.key, full);
  }

  async function save() {
    const bad = rows.map((r) => problem(r.item));
    if (bad.some(Boolean)) { setRows((l) => l.map((r, n) => ({ ...r, error: bad[n] }))); return; }
    setStep("saving"); setError("");
    try {
      const res = await fileItems(rows.map((r) => r.item));
      const done = rows.flatMap((r, n) => { const f = res[n]; return f?.ok ? [{ name: f.name, href: f.href, title: r.item.title || KIND_INFO[r.item.kind].label }] : []; });
      const left = rows.flatMap((r, n) => { const f = res[n]; return f?.ok ? [] : [{ ...r, error: f?.error ?? "This one didn’t save. Try again." }]; });
      setSaved((s) => [...s, ...done]);
      setRows(left);
      setStep(left.length ? "check" : "done");
      if (done.length) router.refresh();
    } catch {
      setError("We couldn’t tell if that saved. Check Tasks before trying again."); setStep("check");
    }
  }

  const kinds = KINDS.filter((k) => k !== "step" || goals.length > 0);
  const waiting = step === "hearing" || step === "sorting";

  return (
    <>
      <div className="ios-sheet-backdrop" onClick={safeToLeave ? onClose : undefined} aria-hidden="true" />
      <div ref={box} className="ios-sheet stack" role="dialog" aria-modal="true" aria-label="Speak to add">
        <div className="ios-grabber" />

        {(step === "starting" || step === "recording") && (
          <div className="stack voice-listen">
            <h2 className="sec-title" role="status">{step === "recording" ? "Listening" : "Starting the microphone"}</h2>
            <span className="voice-dot" data-on={step === "recording"} aria-hidden="true"><MicIcon /></span>
            <span className="ios-num" aria-hidden="true">{Math.floor(seconds / 60)}:{two(seconds % 60)}</span>
            <p className="ios-subhead">Say as many things as you like. “Remind me to call the plumber Friday at 10. Leg day tomorrow. Buy milk.”</p>
            <button type="button" data-first className="btn2 btn2--primary" disabled={step !== "recording"} onClick={finish}>Done talking</button>
            <button type="button" className="text-btn" onClick={() => { letGo(); setStep("words"); }}>Type instead</button>
          </div>
        )}

        {waiting && <p className="ios-pending voice-wait" role="status">{step === "hearing" ? "Writing down what you said" : "Sorting it into the right places"}</p>}

        {step === "words" && (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); if (words.trim()) void sort(words.trim()); }}>
            <label className="field-lg">What do you want to add?
              <textarea data-first rows={5} maxLength={MAX_WORDS} value={words} onChange={(e) => setWords(e.target.value)} />
            </label>
            {error && <p className="err" role="alert">{error}</p>}
            <div className="two-up">
              <button type="submit" className="btn2 btn2--primary" disabled={!words.trim()}>Sort it</button>
              <button type="button" className="btn2" onClick={() => void record()}>{words.trim() ? "Say more" : "Speak"}</button>
            </div>
          </form>
        )}

        {(step === "check" || step === "saving") && (
          <>
            <h2 className="sec-title" data-first tabIndex={-1} style={{ outline: "none" }}>{rows.length === 1 ? "Check this, then save" : `Check these ${rows.length}, then save`}</h2>
            {saved.length > 0 && <p className="ios-subhead" role="status">{saved.length} saved. The rest need another look.</p>}
            {error && <p className="err" role="alert">{error}</p>}
            {rows.map((r) => <Check key={r.key} row={r} kinds={kinds} goals={goals} busy={step === "saving"} onChange={(p) => change(r.key, p)} onMove={(k) => move(r, k)} onRemove={() => { const l = rows.filter((x) => x.key !== r.key); setRows(l); if (!l.length) setStep(saved.length ? "done" : "words"); }} />)}
            <button type="button" className="btn2 btn2--primary" disabled={step === "saving"} onClick={() => void save()}>{step === "saving" ? "Saving" : rows.length === 1 ? "Save" : `Save all ${rows.length}`}</button>
            {!saved.length && <button type="button" className="text-btn" disabled={step === "saving"} onClick={() => setStep("words")}>Change the words</button>}
          </>
        )}

        {step === "done" && (
          <>
            <h2 className="sec-title" role="status">{saved.length === 1 ? "Saved" : `Saved ${saved.length} things`}</h2>
            <div className="ios-list" style={{ margin: 0 }}>
              {saved.map((s, n) => <Link key={n} className="ios-cell" href={s.href} onClick={onClose}><span className="ios-cell-body"><span className="ios-cell-title">{s.title}</span><span className="ios-cell-sub">{s.name}</span></span></Link>)}
            </div>
            <button type="button" data-first className="btn2 btn2--primary" onClick={() => { setWords(""); setSaved([]); void record(); }}>Add more</button>
          </>
        )}

        <button type="button" className="text-btn" disabled={step === "saving"} onClick={onClose}>{step === "done" ? "Close" : safeToLeave ? "Cancel" : "Close without saving"}</button>
      </div>
    </>
  );
}

function Check({ row, kinds, goals, busy, onChange, onMove, onRemove }: { row: Row; kinds: VoiceKind[]; goals: Goal[]; busy: boolean; onChange: (p: Partial<VoiceItem>) => void; onMove: (k: VoiceKind) => void; onRemove: () => void }) {
  const i = row.item, k = i.kind;
  const bodyLabel = k === "workout" ? "Exercises, one a line" : k === "bible" ? "Your reflection" : "Your words";
  return (
    <fieldset className="voice-item stack" disabled={busy} aria-label={i.title || KIND_INFO[k].label}>
      <div className="row-between">
        <select className="field" aria-label="What this is" value={k} onChange={(e) => onMove(e.target.value as VoiceKind)}>
          {kinds.map((x) => <option key={x} value={x}>{KIND_INFO[x].label}</option>)}
        </select>
        <button type="button" className="text-btn text-btn--danger" onClick={onRemove}>Remove</button>
      </div>
      <input className="field" aria-label="Title" placeholder={hasBody(k) ? "Title (optional)" : "Title"} maxLength={200} value={i.title} onChange={(e) => onChange({ title: e.target.value })} />
      {k === "bible" && <input className="field" aria-label="Passage" placeholder="Passage, like Romans 8:28 (optional)" maxLength={80} value={i.passage} onChange={(e) => onChange({ passage: e.target.value })} />}
      {(hasBody(k) || k === "workout") && <label className="field-lg field-lg--sm">{bodyLabel}<textarea rows={hasBody(k) ? 5 : 4} placeholder={k === "workout" ? "Back Squat 4x5" : ""} value={i.text} onChange={(e) => onChange({ text: e.target.value })} /></label>}
      {k === "step" && <select className="field" aria-label="Goal" value={i.goalId} onChange={(e) => onChange({ goalId: e.target.value })}>{goals.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}</select>}
      {hasDate(k) && (
        <div className="voice-when">
          <input className="field" type="date" aria-label="Day" value={i.date} onChange={(e) => onChange({ date: e.target.value })} />
          {hasTime(k) && <input className="field" type="time" aria-label={k === "event" ? "Starts at. Empty means all day" : "Time"} value={i.time} onChange={(e) => onChange({ time: e.target.value, ...(e.target.value ? {} : { endTime: "" }) })} />}
          {k === "event" && i.time && <input className="field" type="time" aria-label="Ends at (optional)" value={i.endTime} onChange={(e) => onChange({ endTime: e.target.value })} />}
          {k === "meal" && <select className="field" aria-label="Meal" value={i.meal} onChange={(e) => onChange({ meal: e.target.value as VoiceItem["meal"] })}>{MEALS.map((m) => <option key={m} value={m}>{cap(m)}</option>)}</select>}
          {canRepeat(k) && <select className="field" aria-label="Repeats" value={i.repeat} onChange={(e) => onChange({ repeat: e.target.value as VoiceItem["repeat"] })}>{REPEATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
        </div>
      )}
      {!hasBody(k) && k !== "workout" && i.text && <input className="field" aria-label="Details" value={i.text} onChange={(e) => onChange({ text: e.target.value })} />}
      <p className="ios-footnote" style={{ color: "var(--ios-label-2)" }}>Goes to {k === "bible" && !i.passage.trim() ? "your Journal, because no passage is named" : KIND_INFO[k].place}</p>
      {row.error && <p className="err" role="alert">{row.error}</p>}
    </fieldset>
  );
}
