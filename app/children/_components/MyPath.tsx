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
import { Icon, Mascot, SoundButton, StepDots } from "./KidUi";
import { chime, Counters, usePad } from "./Workbook";

type Phase = "loading" | "error" | "example" | "ask" | "right" | "shown" | "saving" | "unsaved" | "placed";
const newId = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID()
  : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b, i) => (i === 6 ? (b & 15) | 64 : i === 8 ? (b & 63) | 128 : b).toString(16).padStart(2, "0")).join("").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5"));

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
  if (phase === "loading" || phase === "saving") return <Center mood="thinking">{phase === "saving" ? "Saving your work" : checking ? "Next one" : "Getting your practice"}</Center>;
  if (phase === "error") return <Center>The practice didn&rsquo;t open.<Row><button type="button" className="b-btn" onClick={onBack}>Back</button><button type="button" className="b-btn b-btn--go" onClick={() => void open()}>Try again</button></Row></Center>;
  if (phase === "unsaved") return <Center>That didn&rsquo;t save. Your answers are still here.<Row><button type="button" className="b-btn" onClick={onBack}>Leave</button><button type="button" className="b-btn b-btn--go" onClick={() => void (checking ? askNext() : finish())}>Save again</button></Row></Center>;
  if (phase === "placed") return (
    <Center mood="cheer">Found it, {first}!
      <div style={{ fontSize: 22, fontWeight: 400, color: "var(--mist)", marginTop: 6 }}>You start with: {startsAt}</div>
      <Row><button type="button" className="b-btn" onClick={onBack}>Later</button><button type="button" className="b-btn b-btn--go kid-press" onClick={() => void open()}>Start practice</button></Row>
    </Center>
  );
  if (phase === "example" && example) {
    const { ex, step } = example, finished = step >= ex.steps.length - 1;
    const goal = item && item.skill === skill?.id ? skill.goal : "Here is one to look at";
    const forward = () => { if (finished) { setExample(null); toItem(item!); return; } setExample({ ex, step: step + 1 }); speak(ex.steps[step + 1], 0.92); };
    return (
      <div>
        <TopBar onBack={onBack}><span style={{ color: "var(--mist)" }}>Watch one</span></TopBar>
        <h1 style={{ fontSize: "clamp(27px, 5vw, 38px)", fontWeight: 600, lineHeight: 1.15, margin: "18px 0" }}>{goal}</h1>
        <div className="b-split">
          <div className="b-paper" style={{ textAlign: "center" }}>
            {ex.dots && <Counters {...ex.dots} />}
            {(ex.clock || ex.bar) && <div style={{ display: "grid", placeItems: "center", marginBottom: 12 }}>{ex.clock && <Clock {...ex.clock} />}{ex.bar && <Bar {...ex.bar} />}</div>}
            <div style={{ whiteSpace: "pre-wrap", fontSize: ex.problem.length > 60 ? 22 : ex.problem.length > 13 ? 28 : "clamp(34px, 9vw, 52px)", fontWeight: ex.problem.length > 60 ? 500 : 600, lineHeight: 1.3 }}>{!finished || ex.choices ? ex.problem : ex.problem.length > 16 ? `${ex.problem}\n${ex.result}` : ex.result}</div>
            {/* The choices, to look at rather than tap. The answer lights up at the end. */}
            {ex.choices && <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center", marginTop: 14 }}>{ex.choices.map((c) => { const on = finished && c === ex.result; return <span key={c} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 21, fontWeight: 500, padding: "8px 16px", borderRadius: 16, background: on ? "var(--ink)" : "#EFE3CB", color: on ? "#fff" : "var(--ink)", opacity: finished && !on ? 0.6 : 1 }}>{on && <Icon name="check" size={20} />}{c}</span>; })}</div>}
          </div>
          <div>
            <Steps list={ex.steps.slice(0, step + 1)} at={step} />
            <Row>
              <button type="button" className="b-btn kid-press" onClick={() => speak(ex.steps[step], 0.92)}><Icon name="sound" />Again</button>
              <button type="button" className="b-btn b-btn--go b-grow kid-press" onClick={forward}>{finished ? "My turn" : "Next step"}</button>
            </Row>
          </div>
        </div>
      </div>
    );
  }
  if (!item) return null;

  const hint = !checking && phase === "ask" && tries >= (item.kind === "choice" ? 1 : 2);
  const long = item.kind === "choice" && item.choices!.some((c) => c.length > 10);
  return (
    <div>
      <TopBar onBack={onBack}>
        {checking ? <span style={{ color: "var(--mist)" }}>Finding your starting place</span>
          : pos >= size ? <span style={{ color: "var(--mist)" }}>One more look at this one</span>
          : <StepDots total={size} at={pos} />}
      </TopBar>

      <div className="b-split" style={{ marginTop: 20 }}>
        <div>
          <div className="b-paper" style={{ display: "grid", gap: 16, boxShadow: phase === "right" ? "0 0 0 6px var(--mint)" : tries > 0 ? "0 0 0 6px var(--peach)" : "none", transition: "box-shadow .15s" }}>
            {item.passage && <p style={{ fontSize: 23, lineHeight: 1.5 }}>{item.passage}</p>}
            {item.clock && <div style={{ justifySelf: "center" }}><Clock {...item.clock} /></div>}
            {item.bar && <Bar {...item.bar} />}
            {item.dots && (hint || phase === "shown") && <Counters {...item.dots} />}
            <div style={{ display: "flex", alignItems: "center", gap: 16, justifyContent: "space-between", minHeight: 72 }}>
              <h1 style={{ flex: 1, minWidth: 0, fontSize: item.display.length > 60 ? 24 : item.passage || item.display.length > 13 ? 28 : "clamp(38px, 10vw, 68px)", fontWeight: 600, lineHeight: 1.25, fontVariantNumeric: "tabular-nums", textAlign: item.passage || item.display.length > 13 ? "left" : "center" }}>{item.display}</h1>
              <SoundButton onTap={() => speak(item.say, 0.92)} />
            </div>
          </div>
          <div aria-live="polite">
            {note && phase === "ask" && <p style={{ fontSize: 21, fontWeight: 500, marginTop: 14 }}>{note}</p>}
            {hint && <Steps list={item.steps.slice(0, -1)} />}
            {phase === "shown" && <><Steps list={item.steps} at={item.steps.length - 1} /><p style={{ fontSize: 34, fontWeight: 600, marginTop: 14, color: "var(--moon)" }}>{item.answer}</p></>}
          </div>
        </div>

        <div>
          {phase === "right" && <p role="status" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, fontSize: 40, fontWeight: 600, marginTop: 26 }}><Icon name="star" size={46} style={{ color: "var(--moon)" }} />Yes!</p>}
          {phase === "shown" && <Row><button type="button" className="b-btn b-btn--go b-grow kid-press" autoFocus onClick={() => advance(true)}>I see it now</button></Row>}

          {phase === "ask" && item.kind === "choice" && (
            <div className="b-choices" style={{ display: "grid", gridTemplateColumns: long ? "1fr" : `repeat(${item.choices!.length === 4 ? 2 : item.choices!.length}, minmax(0, 1fr))`, gap: 12, marginTop: 16 }}>
              {item.choices!.map((c) => <button key={c} type="button" className={`b-choice kid-press${long ? " b-choice--long" : ""}`} disabled={ruledOut.includes(c)} onClick={() => answer(c)}>{c}</button>)}
            </div>
          )}

          {phase === "ask" && item.kind === "number" && (
            <div style={{ marginTop: 14 }}>
              <output aria-label="Your answer" className="b-field" style={{ display: "grid", placeItems: "center", minHeight: 76, fontSize: 44, fontWeight: 600, fontVariantNumeric: "tabular-nums", boxShadow: typed ? "inset 0 0 0 3px var(--moon)" : "none", color: typed ? "#fff" : "var(--ios-label-3)" }}>{typed || "?"}</output>
              {pencil && !typed
                ? <Pencil key={`${pos}-${tries}`} childId={childId} onRead={(v) => { setNote(""); setTyped(v); }} onTrouble={(words, down) => { setNote(words); if (down) setPencil(false); }} />
                : <Keys typed={typed} hideDigits={pencil} onType={setTyped} onErase={() => setTyped((t) => (pencil ? "" : t.slice(0, -1)))} onDone={() => answer(typed)} />}
            </div>
          )}

          {phase === "ask" && (
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 10, marginTop: 18 }}>
              {checking ? <button type="button" className="b-btn b-btn--tool kid-press" onClick={() => { if (busy.current) return; busy.current = true; void checked(false); }}>I don&rsquo;t know this yet</button>
                : <button type="button" className="b-btn b-btn--tool kid-press" onClick={showHow}><Icon name="eye" size={22} />Show me how</button>}
              {item.kind === "number" && <button type="button" className="b-btn b-btn--tool kid-press" onClick={() => { setPencil((v) => !v); setTyped(""); }}><Icon name={pencil ? "numbers" : "pencil"} size={22} />{pencil ? "Tap the numbers" : "Write it"}</button>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Center({ children, mood = "idle" }: { children: React.ReactNode; mood?: "idle" | "thinking" | "cheer" }) {
  return <div role="status" style={{ display: "grid", justifyItems: "center", gap: 10, fontSize: 32, fontWeight: 600, textAlign: "center", marginTop: "min(12vh, 110px)", lineHeight: 1.25 }}><Mascot mood={mood} size={190} /><div>{children}</div></div>;
}
function Row({ children }: { children: React.ReactNode }) { return <div className="b-row">{children}</div>; }
function TopBar({ children, onBack }: { children: React.ReactNode; onBack: () => void }) {
  return <div style={{ display: "flex", alignItems: "center", gap: 16, minHeight: 52 }}><button type="button" className="b-btn b-round kid-press" onClick={onBack} aria-label="Stop"><Icon name="close" /></button>{children}</div>;
}
function Steps({ list, at }: { list: string[]; at?: number }) {
  return <ol className="b-steps">{list.map((s, i) => <li key={i} aria-current={at === undefined || i === at ? "step" : undefined}><span>{s}</span></li>)}</ol>;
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
      <div className="b-pad" style={{ position: "relative", height: 230, borderRadius: 28, background: "var(--paper)", overflow: "hidden", marginTop: 12 }}>
        <canvas ref={attach} aria-label="Write the number here" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", touchAction: "none", cursor: "crosshair" }} />
      </div>
      <Row><button type="button" className="b-btn kid-press" onClick={clear}><Icon name="eraser" />Erase</button><button type="button" className="b-btn b-btn--go b-grow kid-press" disabled={looking} onClick={() => void read()}>{looking ? "Looking" : "Read my number"}</button></Row>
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
  return (
    <div style={{ display: "grid", gridTemplateColumns: hideDigits ? "1fr 2fr" : "repeat(3, 1fr)", gap: 10, marginTop: 12 }}>
      {!hideDigits && ["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => <button key={d} type="button" className="b-key kid-press" onClick={() => typed.length < 5 && onType(typed + d)}>{d}</button>)}
      <button type="button" className="b-key kid-press" style={{ display: "grid", placeItems: "center", color: "var(--mist)" }} aria-label="Erase" onClick={onErase}><Icon name="eraser" size={30} /></button>
      {!hideDigits && <button type="button" className="b-key kid-press" onClick={() => typed.length < 5 && onType(`${typed}0`)}>0</button>}
      <button type="button" className="b-key kid-press" disabled={!typed} style={{ background: "var(--moon)", color: "var(--ink)", fontWeight: 600, fontSize: 24, opacity: typed ? 1 : 0.45 }} onClick={onDone}>{hideDigits ? `Yes, ${typed}` : "Done"}</button>
    </div>
  );
}

function Clock({ h, m }: { h: number; m: number }) {
  const hand = (deg: number, len: number, w: number) => { const a = ((deg - 90) * Math.PI) / 180; return <line x1={80} y1={80} x2={80 + Math.cos(a) * len} y2={80 + Math.sin(a) * len} stroke="#1B2559" strokeWidth={w} strokeLinecap="round" />; };
  return (
    <svg viewBox="0 0 160 160" width={190} height={190} role="img" aria-label="A clock with two hands">
      <circle cx={80} cy={80} r={76} fill="#fff" stroke="#1B2559" strokeWidth={4} />
      {Array.from({ length: 12 }, (_, i) => { const a = ((i + 1) * 30 - 90) * Math.PI / 180; return <text key={i} x={80 + Math.cos(a) * 62} y={80 + Math.sin(a) * 62 + 5} textAnchor="middle" fontSize={15} fontWeight={700} fill="#1B2559">{i + 1}</text>; })}
      {hand((h % 12) * 30 + m / 2, 32, 7)}{hand(m * 6, 48, 4)}<circle cx={80} cy={80} r={5} fill="#1B2559" />
    </svg>
  );
}
function Bar({ parts, shaded }: { parts: number; shaded: number }) {
  return <div role="img" aria-label="A bar cut into equal parts, some colored in" style={{ display: "flex", width: "min(100%, 340px)", height: 64, border: "3px solid #1B2559", borderRadius: 14, overflow: "hidden", background: "#fff" }}>{Array.from({ length: parts }, (_, i) => <span key={i} style={{ flex: 1, background: i < shaded ? "#F28A3B" : "#fff", borderLeft: i ? "2px solid #1B2559" : "none" }} />)}</div>;
}
