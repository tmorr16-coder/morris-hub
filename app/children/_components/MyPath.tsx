"use client";

// The child's own path: one short set a day in math or reading.
//
// The page never lectures. A new skill opens with one worked example, a step
// at a time, and then it is his turn. After a miss he tries again, then sees
// the first steps, then the whole answer. Missed ones come back once at the
// end. The first visit finds his starting place, beginning with the easiest
// skill, and never calls anything wrong.

import { useCallback, useEffect, useRef, useState } from "react";
import { openPath, savePath, stepCheck } from "../_lib/path-actions";
import type { CheckAnswer } from "../_lib/path/mastery";
import type { PathExample, PathItem, PathSubject } from "../_lib/path/types";
import { KID, StepDots } from "./KidUi";
import { chime, Counters, usePad } from "./Workbook";

type Phase = "loading" | "error" | "example" | "ask" | "right" | "shown" | "saving" | "unsaved" | "placed";
const newId = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID()
  : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b, i) => (i === 6 ? (b & 15) | 64 : i === 8 ? (b & 63) | 128 : b).toString(16).padStart(2, "0")).join("").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5"));

const btn = (bg: string, ledge: string): React.CSSProperties => ({ padding: "16px 18px", borderRadius: 18, border: "none", background: bg, color: "#fff", fontSize: 22, fontWeight: 800, cursor: "pointer", boxShadow: `0 5px 0 ${ledge}` });
const soft: React.CSSProperties = { padding: "14px 18px", borderRadius: 18, border: "none", background: "var(--ios-fill)", color: "var(--ios-label)", fontSize: 19, fontWeight: 800, cursor: "pointer" };
const card: React.CSSProperties = { background: "var(--ios-cell)", borderRadius: 22, border: "1px solid var(--ios-separator)", padding: "16px 18px" };
const now = () => Date.now();
const label = (it: PathItem) => (it.written ? it.answer : it.display.replace(/\s*=\s*$/, "")).slice(0, 60);

export default function MyPath({ childId, first, subject, speak, onBack, onFinish }: {
  childId: string; first: string; subject: PathSubject;
  speak: (t: string, rate?: number) => void;
  onBack: () => void;
  onFinish: (stars: number, words: string) => void;
}) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [checking, setChecking] = useState(false);
  const [queue, setQueue] = useState<PathItem[]>([]);
  const [pos, setPos] = useState(0);
  const [size, setSize] = useState(0);                       // the set without its corrections
  const [skill, setSkill] = useState<{ id: string; title: string; goal: string } | null>(null);
  const [example, setExample] = useState<{ ex: PathExample; step: number } | null>(null);
  const examples = useRef<Record<string, PathExample>>({});
  const [typed, setTyped] = useState("");
  const [tries, setTries] = useState(0);
  const [ruledOut, setRuledOut] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [pencil, setPencil] = useState(false);
  const [startsAt, setStartsAt] = useState("");
  const setId = useRef("");
  const began = useRef(0);
  const marks = useRef(new Map<string, { skill: string; label: string; firstTry: boolean }>());
  const answers = useRef<CheckAnswer[]>([]);
  const busy = useRef(false);                                // one tap, one answer
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const item = queue[pos] ?? null;

  const say = useCallback((it: PathItem) => { setNote(""); speak(it.say, 0.92); }, [speak]);

  const open = useCallback(async () => {
    setPhase("loading");
    const r = await openPath(childId, subject).catch(() => ({ error: "offline" }) as Awaited<ReturnType<typeof openPath>>);
    setId.current = newId(); began.current = now(); marks.current = new Map(); answers.current = []; busy.current = false;
    setPos(0); setTyped(""); setTries(0); setRuledOut([]); setNote("");
    if (r.check) { setChecking(true); setQueue([r.check]); setSize(0); setPhase("ask"); speak(`Hi ${first}! Let's find your starting place. Just try your best. ${r.check.say}`, 0.95); return; }
    if (r.error || !r.items?.length) { setPhase("error"); return; }
    setChecking(false); setQueue(r.items); setSize(r.items.length); setSkill(r.skill ?? null); examples.current = r.examples ?? {};
    if (r.example && r.skill) { setExample({ ex: r.example, step: 0 }); setPhase("example"); speak(`${r.skill.goal}. Watch this one. ${r.example.steps[0]}`, 0.92); }
    else { setPhase("ask"); say(r.items[0]); }
  }, [childId, subject, first, speak, say]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- opens once, on arrival
  useEffect(() => { void open(); return () => { if (timer.current) clearTimeout(timer.current); }; }, [open]);

  function toItem(next: PathItem) { busy.current = false; setTyped(""); setTries(0); setRuledOut([]); setPhase("ask"); say(next); }

  // ── The starting check ────────────────────────────────────────────────────
  async function checked(right: boolean) {
    const m = /^k(\d+)-/.exec(item!.id);
    answers.current = [...answers.current, { index: Number(m?.[1] ?? 0), right }];
    await askNext();
  }
  async function askNext() {
    setPhase("loading");
    const r = await stepCheck(childId, subject, answers.current, setId.current).catch(() => ({ error: "offline" }) as Awaited<ReturnType<typeof stepCheck>>);
    if (r.item) { setQueue([r.item]); setPos(0); toItem(r.item); return; }
    if (r.done) { setStartsAt(r.startsAt ?? ""); setPhase("placed"); speak(`I found your starting place, ${first}! Ready to practice?`, 1); return; }
    setPhase("unsaved");
  }

  // ── Marking ───────────────────────────────────────────────────────────────
  function answer(given: string) {
    if (!item || busy.current || phase !== "ask") return;
    const right = item.kind === "number" ? given !== "" && Number(given) === Number(item.answer) : given === item.answer;
    if (checking) { busy.current = true; if (right) chime(true); void checked(right); return; }
    const correction = pos >= size;
    if (right) {
      busy.current = true;
      if (!correction && !marks.current.has(item.id)) marks.current.set(item.id, { skill: item.skill, label: label(item), firstTry: tries === 0 });
      chime(true); setPhase("right");
      timer.current = setTimeout(() => advance(false), 850);
      return;
    }
    chime(false);
    const n = tries + 1; setTries(n); setTyped("");
    if (!correction && !marks.current.has(item.id)) marks.current.set(item.id, { skill: item.skill, label: label(item), firstTry: false });
    if (item.kind === "choice") setRuledOut((x) => [...x, given]);
    // Three choices leave one after two misses, so a choice skips the bare "try again".
    const last = item.kind === "choice" ? Math.min(2, (item.choices?.length ?? 3) - 1) : 3;
    if (n >= last) { setPhase("shown"); setNote(""); speak(`Good try. ${item.steps.join(" ")}`, 0.9); }
    else if (n === 1 && item.kind === "number") { setNote("Not yet. Try one more time!"); speak("Not yet. Try one more time!", 0.95); }
    else { setNote("Not yet. Here is a hint."); speak(`Not yet. ${item.steps.slice(0, -1).join(" ")}${item.written ? ` ${item.say}` : ""}`, 0.9); }
  }
  function advance(again: boolean) {
    if (!item) return;
    const q = again && pos < size ? [...queue, item] : queue, next = pos + 1;
    if (again) setQueue(q);
    if (next >= q.length) { void finish(); return; }
    setPos(next); toItem(q[next]);
  }
  async function finish() {
    setPhase("saving");
    const results = [...marks.current.values()], right = results.filter((r) => r.firstTry).length;
    const r = await savePath(childId, { setId: setId.current, subject, seconds: Math.round((now() - began.current) / 1000), results }).catch(() => ({ error: "offline" }) as Awaited<ReturnType<typeof savePath>>);
    if (r.error) { setPhase("unsaved"); return; }
    onFinish(r.stars ?? 0, r.mastered ? `${r.mastered}! That one is solid.${r.nextGoal ? " Something new is next!" : ""}` : `${right} of ${results.length} right the first time!`);
  }

  /** A worked example of this kind, then back to the same problem. Looking it up is fine; it just isn't a first try. */
  function showHow() {
    const ex = item ? examples.current[item.skill] : null;
    if (!item || !ex || busy.current) return;
    if (pos < size && !marks.current.has(item.id)) marks.current.set(item.id, { skill: item.skill, label: label(item), firstTry: false });
    setExample({ ex, step: 0 }); setPhase("example"); speak(ex.steps[0], 0.92);
  }

  // ── Screens ───────────────────────────────────────────────────────────────
  if (phase === "loading" || phase === "saving") return <Center>{phase === "saving" ? "Saving your work…" : checking ? "Next one…" : "Getting your practice…"}</Center>;
  if (phase === "error") return <Center>The practice didn&rsquo;t open.<Row><button type="button" style={soft} onClick={onBack}>← Back</button><button type="button" style={btn(KID.green, KID.greenDark)} onClick={() => void open()}>Try again</button></Row></Center>;
  if (phase === "unsaved") return <Center>That didn&rsquo;t save. Your answers are still here.<Row><button type="button" style={soft} onClick={onBack}>← Leave</button><button type="button" style={btn(KID.green, KID.greenDark)} onClick={() => void (checking ? askNext() : finish())}>Save again</button></Row></Center>;
  if (phase === "placed") return (
    <Center>🎯 Found it, {first}!
      <div style={{ fontSize: 20, fontWeight: 600, color: "var(--ios-label-2)", marginTop: 8 }}>You start with: {startsAt}</div>
      <Row><button type="button" style={soft} onClick={onBack}>Later</button><button type="button" style={btn(KID.green, KID.greenDark)} onClick={() => void open()}>Start practice →</button></Row>
    </Center>
  );
  if (phase === "example" && example) {
    const { ex, step } = example, finished = step >= ex.steps.length - 1;
    const goal = item && item.skill === skill?.id ? skill.goal : "Here is one to look at";
    const forward = () => { if (finished) { setExample(null); toItem(item!); return; } setExample({ ex, step: step + 1 }); speak(ex.steps[step + 1], 0.92); };
    return (
      <div>
        <TopBar onBack={onBack}><span style={{ fontSize: 17, fontWeight: 800, color: "var(--ios-label-2)" }}>Watch one</span></TopBar>
        <h1 style={{ fontSize: 28, fontWeight: 800, lineHeight: 1.2, margin: "16px 0 14px", textAlign: "center" }}>🎯 {goal}</h1>
        <div style={{ ...card, textAlign: "center" }}>
          {ex.dots && <Counters {...ex.dots} />}
          {(ex.clock || ex.bar) && <div style={{ display: "grid", placeItems: "center", marginBottom: 12 }}>{ex.clock && <Clock {...ex.clock} />}{ex.bar && <Bar {...ex.bar} />}</div>}
          <div style={{ whiteSpace: "pre-wrap", fontSize: ex.problem.length > 60 ? 20 : ex.problem.length > 13 ? 27 : "clamp(30px, 9vw, 42px)", fontWeight: 800, lineHeight: 1.3 }}>{!finished || ex.choices ? ex.problem : ex.problem.length > 16 ? `${ex.problem}\n${ex.result}` : ex.result}</div>
          {/* The choices, to look at rather than tap. The answer lights up at the end. */}
          {ex.choices && <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center", marginTop: 12 }}>{ex.choices.map((c) => <span key={c} style={{ fontSize: 20, fontWeight: 800, padding: "8px 14px", borderRadius: 12, border: `3px solid ${finished && c === ex.result ? KID.green : "var(--ios-separator)"}`, opacity: finished && c !== ex.result ? 0.55 : 1 }}>{finished && c === ex.result ? "✓ " : ""}{c}</span>)}</div>}
        </div>
        <ol aria-live="polite" style={{ listStyle: "none", padding: 0, margin: "14px 0 0", display: "grid", gap: 8 }}>
          {ex.steps.slice(0, step + 1).map((s, i) => <li key={i} style={{ fontSize: 20, lineHeight: 1.35, fontWeight: i === step ? 800 : 600, color: i === step ? "var(--ios-label)" : "var(--ios-label-2)" }}>{i + 1}. {s}</li>)}
        </ol>
        <Row>
          <button type="button" style={soft} onClick={() => speak(ex.steps[step], 0.92)}>🔊 Again</button>
          <button type="button" className="kid-press" style={{ ...btn(KID.green, KID.greenDark), flex: 1 }} onClick={forward}>{finished ? "My turn →" : "Next step →"}</button>
        </Row>
      </div>
    );
  }
  if (!item) return null;

  const hint = !checking && phase === "ask" && tries >= (item.kind === "choice" ? 1 : 2);
  const edge = phase === "right" ? KID.green : tries > 0 ? KID.orange : "var(--ios-separator)";
  return (
    <div>
      <TopBar onBack={onBack}>
        {checking ? <span style={{ fontSize: 17, fontWeight: 800, color: "var(--ios-label-2)" }}>Finding your starting place</span>
          : pos >= size ? <span style={{ fontSize: 17, fontWeight: 800, color: "var(--ios-label-2)" }}>One more look at this one</span>
          : <StepDots total={size} at={pos} />}
      </TopBar>

      {item.passage && <p style={{ ...card, fontSize: 22, lineHeight: 1.5, fontWeight: 500, margin: "16px 0 0" }}>{item.passage}</p>}
      <div style={{ ...card, border: `4px solid ${edge}`, marginTop: 16, textAlign: "center", minHeight: 110, display: "grid", placeItems: "center", alignContent: "center", gap: 12 }}>
        {item.clock && <Clock {...item.clock} />}
        {item.bar && <Bar {...item.bar} />}
        {item.dots && (hint || phase === "shown") && <Counters {...item.dots} />}
        <div style={{ display: "flex", alignItems: "center", gap: 14, justifyContent: "center" }}>
          <div style={{ fontSize: item.display.length > 60 ? 23 : item.display.length > 13 ? 28 : "clamp(30px, 9vw, 50px)", fontWeight: 800, lineHeight: 1.3, fontVariantNumeric: "tabular-nums" }}>{item.display}</div>
          <button type="button" className="kid-press" onClick={() => speak(item.say, 0.92)} aria-label="Hear it again" style={{ background: KID.blue, color: "#fff", border: "none", borderRadius: 999, width: 54, height: 54, fontSize: 23, flexShrink: 0, boxShadow: `0 4px 0 ${KID.blueDark}`, cursor: "pointer" }}>🔊</button>
        </div>
      </div>

      <div aria-live="polite">
        {note && phase === "ask" && <p style={{ fontSize: 19, fontWeight: 800, margin: "12px 0 0", textAlign: "center" }}>{note}</p>}
        {hint && <Steps list={item.steps.slice(0, -1)} />}
        {phase === "shown" && <><Steps list={item.steps} /><p style={{ fontSize: 26, fontWeight: 900, textAlign: "center", margin: "12px 0 0" }}>{item.answer}</p></>}
        {phase === "right" && <p style={{ fontSize: 30, fontWeight: 900, textAlign: "center", margin: "14px 0 0" }}>⭐ Yes!</p>}
      </div>

      {phase === "shown" && <Row><button type="button" className="kid-press" autoFocus style={{ ...btn(KID.green, KID.greenDark), flex: 1 }} onClick={() => advance(true)}>I see it now →</button></Row>}

      {phase === "ask" && item.kind === "choice" && (
        <div style={{ display: "grid", gridTemplateColumns: item.choices!.some((c) => c.length > 10) ? "1fr" : `repeat(${item.choices!.length === 4 ? 2 : item.choices!.length}, minmax(0, 1fr))`, gap: 12, marginTop: 16 }}>
          {item.choices!.map((c) => {
            const out = ruledOut.includes(c);
            return <button key={c} type="button" className="kid-press" disabled={out} onClick={() => answer(c)} style={{ ...btn(out ? "var(--ios-fill)" : KID.blue, out ? "transparent" : KID.blueDark), fontSize: c.length > 10 ? 21 : 25, minHeight: 70, color: out ? "var(--ios-label-3)" : "#fff", textDecoration: out ? "line-through" : "none", overflowWrap: "anywhere" }}>{c}</button>;
          })}
        </div>
      )}

      {phase === "ask" && item.kind === "number" && (
        <div style={{ marginTop: 14 }}>
          <output aria-label="Your answer" style={{ display: "block", minHeight: 58, borderRadius: 16, border: "3px solid var(--ios-separator)", background: "var(--ios-cell)", fontSize: 38, fontWeight: 900, textAlign: "center", lineHeight: "52px", fontVariantNumeric: "tabular-nums", color: typed ? "var(--ios-label)" : "var(--ios-label-3)" }}>{typed || "?"}</output>
          {pencil && !typed
            ? <Pencil key={`${pos}-${tries}`} childId={childId} onRead={(v) => { setNote(""); setTyped(v); }} onTrouble={(words, down) => { setNote(words); if (down) setPencil(false); }} />
            : <Keys typed={typed} hideDigits={pencil} onType={setTyped} onErase={() => setTyped((t) => (pencil ? "" : t.slice(0, -1)))} onDone={() => answer(typed)} />}
          <button type="button" onClick={() => { setPencil((v) => !v); setTyped(""); }} style={{ display: "block", margin: "12px auto 0", background: "none", border: "none", fontSize: 16, fontWeight: 700, color: "var(--ios-label-2)", padding: 10, cursor: "pointer" }}>{pencil ? "Tap the numbers instead" : "✏️ Write it instead"}</button>
        </div>
      )}

      {phase === "ask" && !checking && <button type="button" onClick={showHow} style={{ ...soft, display: "block", margin: "14px auto 0", fontSize: 17 }}>🦉 Show me how</button>}
      {checking && phase === "ask" && <button type="button" onClick={() => { if (busy.current) return; busy.current = true; void checked(false); }} style={{ ...soft, display: "block", margin: "14px auto 0" }}>I don&rsquo;t know this yet</button>}
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) { return <div role="status" style={{ fontSize: 26, fontWeight: 800, textAlign: "center", marginTop: 70, lineHeight: 1.35 }}>{children}</div>; }
function Row({ children }: { children: React.ReactNode }) { return <div style={{ display: "flex", gap: 12, marginTop: 16, justifyContent: "center" }}>{children}</div>; }
function TopBar({ children, onBack }: { children: React.ReactNode; onBack: () => void }) {
  return <div style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 46 }}><button type="button" onClick={onBack} aria-label="Stop" style={{ background: "var(--ios-fill)", border: "none", borderRadius: 999, width: 46, height: 46, fontSize: 20, fontWeight: 800, color: "var(--ios-label)", flexShrink: 0, cursor: "pointer" }}>✕</button>{children}</div>;
}
function Steps({ list }: { list: string[] }) {
  return <ol style={{ ...card, listStyle: "none", margin: "12px 0 0", display: "grid", gap: 6 }}>{list.map((s, i) => <li key={i} style={{ fontSize: 19, lineHeight: 1.35, fontWeight: 600 }}>{i + 1}. {s}</li>)}</ol>;
}

/** Writing the number. What was read is shown back first, so a misread is never counted as a miss. */
function Pencil({ childId, onRead, onTrouble }: { childId: string; onRead: (v: string) => void; onTrouble: (words: string, down: boolean) => void }) {
  const { attach, down, move, up, clear, snapshot } = usePad(() => undefined);
  const [looking, setLooking] = useState(false);
  async function read() {
    const image = snapshot();
    if (!image || looking) return;
    setLooking(true);
    let got: string | null = null;
    try {
      const res = await fetch("/api/children/workbook/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ childId, image, kind: "number" }) });
      if (res.ok) got = String((await res.json()).read ?? "");
    } catch { /* the keys are still there */ }
    setLooking(false);
    if (got === null) onTrouble("I can\u2019t read writing right now. Tap the numbers.", true);
    else if (!got) { clear(); onTrouble("I couldn\u2019t read that. Write it a little bigger!", false); }
    else onRead(got.slice(0, 5));
  }
  return (
    <>
      <div style={{ position: "relative", height: 200, borderRadius: 20, background: "#fff", border: "3px solid var(--ios-separator)", overflow: "hidden", marginTop: 10 }}>
        <canvas ref={attach} aria-label="Write the number here" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", touchAction: "none", cursor: "crosshair" }} />
      </div>
      <Row><button type="button" style={soft} onClick={clear}>Erase</button><button type="button" className="kid-press" disabled={looking} style={{ ...btn(KID.blue, KID.blueDark), flex: 1, opacity: looking ? 0.6 : 1 }} onClick={() => void read()}>{looking ? "Looking…" : "Read my number"}</button></Row>
    </>
  );
}

/** Big number keys. A keyboard works too, for practice on a computer. */
function Keys({ typed, hideDigits, onType, onErase, onDone }: { typed: string; hideDigits: boolean; onType: (v: string) => void; onErase: () => void; onDone: () => void }) {
  const live = useRef({ typed, onType, onErase, onDone });
  useEffect(() => { live.current = { typed, onType, onErase, onDone }; });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const l = live.current;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (/^\d$/.test(e.key)) { if (l.typed.length < 5) l.onType(l.typed + e.key); }
      else if (e.key === "Backspace") l.onErase();
      else if (e.key === "Enter" && l.typed) { e.preventDefault(); l.onDone(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const key: React.CSSProperties = { minHeight: 56, borderRadius: 16, border: "1px solid var(--ios-separator)", background: "var(--ios-cell)", color: "var(--ios-label)", fontSize: 27, fontWeight: 800, cursor: "pointer" };
  return (
    <div style={{ display: "grid", gridTemplateColumns: hideDigits ? "1fr 2fr" : "repeat(3, 1fr)", gap: 8, marginTop: 10 }}>
      {!hideDigits && ["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => <button key={d} type="button" className="kid-press" style={key} onClick={() => typed.length < 5 && onType(typed + d)}>{d}</button>)}
      <button type="button" className="kid-press" style={{ ...key, fontSize: 18 }} onClick={onErase}>Erase</button>
      {!hideDigits && <button type="button" className="kid-press" style={key} onClick={() => typed.length < 5 && onType(`${typed}0`)}>0</button>}
      <button type="button" className="kid-press" disabled={!typed} style={{ ...btn(KID.green, KID.greenDark), padding: "10px 12px", opacity: typed ? 1 : 0.5 }} onClick={onDone}>{hideDigits ? `Yes, ${typed}` : "Done"}</button>
    </div>
  );
}

function Clock({ h, m }: { h: number; m: number }) {
  const hand = (deg: number, len: number, w: number) => { const a = ((deg - 90) * Math.PI) / 180; return <line x1={80} y1={80} x2={80 + Math.cos(a) * len} y2={80 + Math.sin(a) * len} stroke="#1c1c1e" strokeWidth={w} strokeLinecap="round" />; };
  return (
    <svg viewBox="0 0 160 160" width={190} height={190} role="img" aria-label="A clock with two hands">
      <circle cx={80} cy={80} r={76} fill="#fff" stroke="#1c1c1e" strokeWidth={4} />
      {Array.from({ length: 12 }, (_, i) => { const a = ((i + 1) * 30 - 90) * Math.PI / 180; return <text key={i} x={80 + Math.cos(a) * 62} y={80 + Math.sin(a) * 62 + 5} textAnchor="middle" fontSize={15} fontWeight={700} fill="#1c1c1e">{i + 1}</text>; })}
      {hand((h % 12) * 30 + m / 2, 32, 7)}{hand(m * 6, 48, 4)}<circle cx={80} cy={80} r={5} fill="#1c1c1e" />
    </svg>
  );
}
function Bar({ parts, shaded }: { parts: number; shaded: number }) {
  return <div role="img" aria-label="A bar cut into equal parts, some colored in" style={{ display: "flex", width: "min(100%, 340px)", height: 64, border: "3px solid #1c1c1e", borderRadius: 8, overflow: "hidden", background: "#fff" }}>{Array.from({ length: parts }, (_, i) => <span key={i} style={{ flex: 1, background: i < shaded ? KID.orange : "#fff", borderLeft: i ? "2px solid #1c1c1e" : "none" }} />)}</div>;
}
