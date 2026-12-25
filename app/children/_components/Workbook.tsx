"use client";

// Buddy's workbook, on the child's screen.
//
// One problem to a page. Buddy says it, the child writes the answer with the
// pencil, and the page marks itself a moment after the pencil lifts — no
// keyboard, no Send button, nothing to read first. A miss gets a second go,
// then the answer to trace, and comes back once at the end (Kumon's
// corrections). The set is short enough to finish in one sitting.

import { useCallback, useEffect, useRef, useState } from "react";
import { startWorkbook, recordWorkbook } from "../_lib/learning-actions";
import { answerOf, labelOf, matches, demoFor, guidedFor, MATH_SKILLS, type Demo, type WorkItem, type WorkResult } from "../_lib/workbook";
import { Icon, Mascot, StepDots } from "./KidUi";

type Phase = "loading" | "writing" | "checking" | "right" | "retry" | "trace" | "selfcheck" | "done" | "error";

/**
 * How long the page waits after the pencil lifts before it marks.
 * A first grader pauses between letters and between the digits of "15", so
 * the wait has to outlast that pause without making a finished answer feel
 * ignored. A half-written answer that is read early is not marked at all
 * (see the prefix rule in check), so these can stay short.
 */
const WAIT_NUMBER_MS = 1700;
const WAIT_WORD_MS = 2800;
const WAIT_TRACE_MS = 2000;
/** How long a miss stays on the page before it is wiped, so the child sees what was marked. */
const SHOW_MISS_MS = 1100;

const INK = "#1B2559";

/** A short two-note chime: instant, where a spoken "Yes!" would talk over the next question. */
export function chime(good: boolean) {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    const notes = good ? [660, 880] : [330];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.12 + 0.25);
      o.connect(g); g.connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.12); o.stop(ctx.currentTime + i * 0.12 + 0.3);
    });
    setTimeout(() => ctx.close().catch(() => undefined), 800);
  } catch { /* no sound is fine */ }
}

/**
 * The writing box. Pointer events, so the Apple Pencil's pressure thickens the
 * line; once a pencil has been seen, fingers and the resting palm are ignored.
 */
export function usePad(onInk: () => void) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const penSeen = useRef(false);
  const hasInk = useRef(false);
  /** Goes up with every stroke, so a mark for an older picture can be thrown away. */
  const strokes = useRef(0);
  const inkCb = useRef(onInk);
  useEffect(() => { inkCb.current = onInk; });

  const size = useCallback(() => {
    const c = ref.current; if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = c.getBoundingClientRect();
    c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = INK;
    hasInk.current = false;
  }, []);
  // Measure the box when it appears and whenever its size changes. It used to
  // be measured once, when the page loaded — before the box was on screen —
  // so the first strokes went onto a 300×150 surface stretched to fit, and
  // landed away from the pencil until Erase measured it properly.
  const [node, setNode] = useState<HTMLCanvasElement | null>(null);
  const attach = useCallback((el: HTMLCanvasElement | null) => { ref.current = el; setNode(el); }, []);
  useEffect(() => {
    if (!node) return;
    size();
    let w = node.clientWidth, h = node.clientHeight;
    const ro = new ResizeObserver(() => {
      // Only a real change of size: re-measuring wipes the ink.
      if (drawing.current || (node.clientWidth === w && node.clientHeight === h)) return;
      w = node.clientWidth; h = node.clientHeight;
      size();
    });
    ro.observe(node);
    return () => ro.disconnect();
  }, [node, size]);

  const at = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const down = (e: React.PointerEvent) => {
    if (e.pointerType === "pen") penSeen.current = true;
    if (penSeen.current && e.pointerType === "touch") return;      // the palm
    e.preventDefault();
    ref.current!.setPointerCapture(e.pointerId);
    drawing.current = true; last.current = at(e);
    const ctx = ref.current!.getContext("2d")!;
    ctx.beginPath(); ctx.arc(last.current.x, last.current.y, 2.5, 0, Math.PI * 2); ctx.fillStyle = INK; ctx.fill();
    hasInk.current = true; strokes.current += 1; inkCb.current();
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current || !last.current) return;
    if (penSeen.current && e.pointerType === "touch") return;
    const p = at(e);
    const ctx = ref.current!.getContext("2d")!;
    ctx.lineWidth = e.pointerType === "pen" ? 3 + (e.pressure || 0.5) * 5 : 6;
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    last.current = p;
  };
  const up = () => { if (drawing.current) { drawing.current = false; last.current = null; inkCb.current(); } };

  const clear = useCallback(() => { size(); }, [size]);
  /** The answer as a small picture on white, for the reader. */
  const snapshot = useCallback((): string | null => {
    const c = ref.current; if (!c || !hasInk.current) return null;
    const scale = Math.min(1, 700 / c.width);
    const out = document.createElement("canvas");
    out.width = Math.round(c.width * scale); out.height = Math.round(c.height * scale);
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(c, 0, 0, out.width, out.height);
    return out.toDataURL("image/png");
  }, []);
  return { ref, attach, down, move, up, clear, snapshot, hasInk, drawing, strokes };
}

export default function Workbook({ childId, first, mode = "mixed", taskId, speak: speakOut, onBack, onFinish }: {
  childId: string; first: string;
  /** Pages a parent assigned: the set comes from that job, and finishing it finishes the job. */
  taskId?: string;
  /** "math" is a whole sitting of math; "mixed" is today's spelling, sight words and math. */
  mode?: "mixed" | "math";
  speak: (t: string, rate?: number) => void;
  onBack: () => void;
  onFinish: (stars: number, firstTry: number, total: number) => void;
}) {
  // What Buddy last said stays written on the page, so nothing depends on
  // having caught it by ear. A spelling word is the one thing that must be
  // heard and not seen, so those lines are written with the word left out.
  const [caption, setCaption] = useState("");
  const [readBack, setReadBack] = useState<string | null>(null);
  const tell = useCallback((text: string, rate?: number, written?: string) => {
    setCaption(written ?? text);
    speakOut(text, rate);
  }, [speakOut]);
  const [phase, setPhase] = useState<Phase>("loading");
  const [queue, setQueue] = useState<WorkItem[]>([]);
  const [pos, setPos] = useState(0);
  const [total, setTotal] = useState(0);
  const [level, setLevel] = useState(1);
  const [tries, setTries] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const results = useRef<Map<string, WorkResult>>(new Map());
  const corrected = useRef<Set<string>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const phaseRef = useRef<Phase>("loading");
  useEffect(() => { phaseRef.current = phase; }, [phase]);
  const item = queue[pos] ?? null;

  const say = useCallback((it: WorkItem) => {
    if (it.type === "spell") tell(`Write the word: ${it.word}.`, 0.9, "Write the word you hear. Tap the speaker to hear it again.");
    else if (it.type === "copy") tell(`Write this word: ${it.word}.`, 0.9);
    else tell(it.say, 0.95);
  }, [tell]);

  // The pencil lifted: wait a breath, then mark it. A new stroke resets the wait.
  const pad = usePad(() => {
    if (timer.current) clearTimeout(timer.current);
    if (phaseRef.current !== "writing" && phaseRef.current !== "retry" && phaseRef.current !== "trace") return;
    if (pad.drawing.current) return;
    const wait = phaseRef.current === "trace" ? WAIT_TRACE_MS : item?.type === "math" ? WAIT_NUMBER_MS : WAIT_WORD_MS;
    timer.current = setTimeout(() => { void check(); }, wait);
  });

  useEffect(() => {
    let alive = true;
    startWorkbook(childId, mode, taskId).then((r) => {
      if (!alive) return;
      if (r.error || !r.items?.length) { setPhase("error"); return; }
      setQueue(r.items); setTotal(r.items.length); setLevel(r.level ?? 1); setPhase("writing");
      // A new rung of the ladder opens with its lesson; otherwise straight to work.
      const hasMath = r.items.some((it) => it.type === "math");
      if (r.newSkill && hasMath) { firstItem.current = r.items[0]; openLesson(r.level ?? 1, r.items); }
      else say(r.items[0]);
    });
    return () => { alive = false; if (timer.current) clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  }, [childId]);

  // ── The lesson ────────────────────────────────────────────────────────────
  // Buddy teaches before he asks: the goal in the child's words, the idea in
  // two or three spoken lines, and one worked example. It opens by itself the
  // first time a skill comes up, and "Teach me" brings it back on any math page.
  //
  // Three parts, the way a teacher does it: the idea; "watch me" on a worked
  // example with its own numbers, a step at a time; then one to do together
  // with the hint already showing — before he is on his own again. The
  // example is made fresh each time and is never a problem from his pages,
  // so a lesson cannot hand him an answer.
  const [lesson, setLesson] = useState<{ skill: number; demo: Demo; step: number } | null>(null);
  const firstItem = useRef<WorkItem | null>(null);
  const lessons = useRef(0);
  const [together, setTogether] = useState(false);
  function openLesson(skill: number, items: WorkItem[] = queue) {
    if (timer.current) clearTimeout(timer.current);
    const k = MATH_SKILLS[skill - 1];
    if (!k) return;
    lessons.current += 1;
    const avoid = items.filter((it) => it.type === "math").map((it) => (it.type === "math" ? it.display : ""));
    // step −1 is the idea; 0…n−1 are the worked steps; n shows the finished line.
    setLesson({ skill, demo: demoFor(skill, Date.now() + lessons.current * 7919, avoid), step: -1 });
    tell(`${k.goal}. ${k.teach.join(" ")}`, 0.9);
  }
  function nextLessonStep() {
    if (!lesson) return;
    const step = lesson.step + 1;
    if (step > lesson.demo.steps.length) { closeLesson(); return; }
    setLesson({ ...lesson, step });
    if (step === 0) tell(`Watch me. ${lesson.demo.steps[0]}`, 0.9);
    else if (step < lesson.demo.steps.length) tell(lesson.demo.steps[step], 0.9);
    else tell("Now let's do one together.", 0.95);
  }
  function closeLesson() {
    if (!lesson) return;
    const skill = lesson.skill;
    setLesson(null);
    firstItem.current = null;
    // One to do together, slotted in before the page he was on. It carries its
    // hint from the start and does not count toward the score.
    const guided = guidedFor(skill, Date.now() % 100000, queue.filter((it) => it.type === "math").map((it) => (it.type === "math" ? it.display : "")));
    const q = [...queue.slice(0, pos), guided, ...queue.slice(pos)];
    setQueue(q); setTotal((t) => t + 1);
    setTries(0); setNote(null); pad.clear(); setPhase("writing");
    setHint(true); setTogether(true);
    say(guided);
  }

  function record(it: WorkItem, firstTry: boolean, n: number) {
    if (it.id.startsWith("g")) return;      // the one done together is practice, not a mark
    if (!results.current.has(it.id)) results.current.set(it.id, { id: it.id, label: labelOf(it), firstTry, tries: n });
  }

  function advance(missed: boolean) {
    if (!item) return;
    let q = queue;
    // Corrections: a missed page comes back once, at the end.
    if (missed && !item.id.startsWith("g") && !corrected.current.has(item.id)) { corrected.current.add(item.id); q = [...queue, item]; setQueue(q); }
    const next = pos + 1;
    if (next >= q.length) { void finish(); return; }
    setPos(next); setTries(0); setNote(null); setHint(false); setTogether(false); setReadBack(null); pad.clear(); setPhase("writing");
    say(q[next]);
  }

  async function check(asked = false) {
    if (!item || !pad.hasInk.current) return;
    if (phaseRef.current === "trace") { advance(true); return; }
    const image = pad.snapshot();
    if (!image) return;
    const before = phaseRef.current;
    const inkAt = pad.strokes.current;
    setPhase("checking");
    let read: string | null = null;
    try {
      const res = await fetch("/api/children/workbook/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ childId, image, kind: item.type === "math" ? "number" : "word" }) });
      if (res.ok) read = String((await res.json()).read ?? "");
    } catch { /* fall through to self-check */ }

    // The reader is down: show the answer and let the child mark it, the way a
    // paper workbook's answer page does.
    if (read === null) { setPhase("selfcheck"); return; }

    // More was written while the page was looking: that mark is for an old
    // picture. Say nothing and wait for the pencil to stop again.
    if (pad.strokes.current !== inkAt) { setPhase(before); return; }

    // Half an answer is not a wrong answer. "1" on the way to "15", or "ca" on
    // the way to "cake", was read too soon: leave the ink and keep waiting.
    // (Tapping Done says "this is my answer", so then it is marked as written.)
    const want = answerOf(item);
    setReadBack(read || null);
    if (!asked && read !== "" && read !== want && want.startsWith(read)) { setPhase(before); return; }

    if (read === "") {
      setNote("I couldn't read that. Write it a little bigger!");
      tell("I couldn't read that. Try a little bigger.", 1);
      setPhase(before);
      setTimeout(() => pad.clear(), SHOW_MISS_MS);
      return;
    }

    const n = tries + 1;
    if (matches(item, read)) {
      record(item, n === 1 && !corrected.current.has(item.id), n);
      chime(true); setPhase("right");
      setTimeout(() => advance(false), 900);
      return;
    }

    // A miss. The ladder is the same every time, so it is never a surprise:
    // try again → a hint → the answer to trace. The answer comes last.
    chime(false);
    setTries(n);
    if (n === 1) {
      setNote("Not yet. Try one more time!");
      setPhase("retry");
      if (item.type !== "math") tell(`Not yet. Listen again: ${item.word}.`, 0.85, item.type === "spell" ? "Not yet. Listen again." : undefined);
      else setCaption("Not yet. Try one more time!");
      setTimeout(() => pad.clear(), SHOW_MISS_MS);
    } else if (n === 2) {
      setHint(true);
      setNote(item.type === "math" ? (item.hint.kind === "dots" ? "Here's a hint. Count the dots!" : item.hint.text) : "Here's a hint. Listen to each sound.");
      setPhase("retry");
      tell(item.type === "math" ? (item.hint.kind === "dots" ? "Here's a hint. Count the dots." : `Here's a hint. ${item.hint.text}`) : `Here's a hint. It starts with ${item.word[0]}. ${item.word}.`, 0.85, item.type === "spell" ? `Here's a hint. It starts with ${item.word[0]}.` : undefined);
      setTimeout(() => pad.clear(), SHOW_MISS_MS);
    } else {
      record(item, false, n);
      setNote("Here it is. Trace over it!");
      tell(item.type === "math" ? `It's ${item.answer}. Trace it.` : `Here is ${item.word}. Trace it.`, 0.9);
      setTimeout(() => { pad.clear(); setPhase("trace"); }, SHOW_MISS_MS);
    }
  }

  function selfMark(right: boolean) {
    if (!item) return;
    record(item, right && tries === 0 && !corrected.current.has(item.id), tries + 1);
    chime(right);
    advance(!right);
  }

  async function finish() {
    setPhase("done");
    const all = [...results.current.values()];
    const firstTry = all.filter((r) => r.firstTry).length;
    const math = all.filter((r) => /\d/.test(r.label));
    const r = await recordWorkbook(childId, { level, results: all, mathFirstTry: math.filter((m) => m.firstTry).length, mathTotal: math.length, taskId });
    onFinish(r.stars ?? 1, firstTry, all.length);
  }

  if (phase === "loading") return <div role="status" style={{ display: "grid", justifyItems: "center", gap: 10, fontSize: 30, fontWeight: 600, marginTop: "min(12vh, 110px)" }}><Mascot mood="thinking" size={190} />Getting your pages</div>;
  if (phase === "error") return (
    <div role="alert" style={{ display: "grid", justifyItems: "center", gap: 18, marginTop: 80 }}>
      <div style={{ fontSize: 28, fontWeight: 600 }}>The pages didn&rsquo;t open.</div>
      <button type="button" className="b-btn" onClick={onBack}>Back</button>
    </div>
  );
  if (phase === "done" || !item) return <div role="status" style={{ display: "grid", justifyItems: "center", gap: 10, fontSize: 32, fontWeight: 600, marginTop: "min(12vh, 110px)" }}><Mascot mood="cheer" size={190} />All done, {first}!</div>;

  if (lesson != null) {
    const k = MATH_SKILLS[lesson.skill - 1];
    const { demo, step } = lesson;
    const idea = step < 0;
    const finished = step >= demo.steps.length;
    const sayAgain = () => tell(idea ? `${k.goal}. ${k.teach.join(" ")}` : finished ? demo.steps.join(" ") : demo.steps[step], 0.9);
    const line = finished ? demo.result : demo.problem;
    return (
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 16, minHeight: 52 }}>
          <button type="button" className="b-btn b-round kid-press" onClick={onBack} aria-label="Stop"><Icon name="close" /></button>
          <span style={{ color: "var(--mist)" }}>{idea ? "The idea" : "Watch me"}</span>
        </div>
        <h1 style={{ fontSize: "clamp(27px, 5vw, 38px)", fontWeight: 600, lineHeight: 1.15, margin: "18px 0" }}>{k.goal}</h1>
        {idea ? (
          <div className="b-paper" style={{ display: "grid", gap: 12, fontSize: 24, lineHeight: 1.35 }}>{k.teach.map((l, i) => <p key={i}>{l}</p>)}</div>
        ) : (
          <>
            <div className="b-paper" style={{ textAlign: "center" }}>
              {demo.dots && <Counters {...demo.dots} />}
              {/* The answer is on the page only once the last step has been walked through. */}
              <div style={{ fontSize: line.length > 22 ? 28 : "clamp(34px, 9vw, 56px)", fontWeight: 600, fontVariantNumeric: "tabular-nums", lineHeight: 1.25 }}>{line}</div>
            </div>
            <ol className="b-steps" aria-live="polite">{demo.steps.slice(0, Math.min(step + 1, demo.steps.length)).map((l, i) => <li key={i} aria-current={i === step || finished ? "step" : undefined}><span>{l}</span></li>)}</ol>
          </>
        )}
        <div className="b-row">
          <button type="button" className="b-btn kid-press" onClick={sayAgain}><Icon name="sound" />Again</button>
          <button type="button" className="b-btn b-btn--go b-grow kid-press" onClick={nextLessonStep}>{idea ? "Show me one" : finished ? "Let\u2019s try one together" : step === demo.steps.length - 1 ? "So the answer is" : "Next step"}</button>
        </div>
        <div className="b-foot" style={{ marginTop: 12 }}><button type="button" onClick={() => { setLesson(null); const it = firstItem.current ?? item; firstItem.current = null; if (it) say(it); }}>Skip the lesson</button></div>
      </div>
    );
  }

  const isCorrection = pos >= total;
  const showAnswer = phase === "trace" || phase === "selfcheck";
  const ring = phase === "right" ? "0 0 0 6px var(--mint)" : phase === "retry" || phase === "trace" ? "0 0 0 6px var(--peach)" : "none";

  return (
    <div>
      {/* Where you are: marks, not numbers to read. */}
      <div style={{ display: "flex", alignItems: "center", gap: 16, minHeight: 52 }}>
        <button type="button" className="b-btn b-round kid-press" onClick={onBack} aria-label="Stop"><Icon name="close" /></button>
        {isCorrection ? <span style={{ color: "var(--mist)" }}>One more look at this one</span> : <StepDots total={total} at={pos} />}
      </div>
      {together && <p style={{ fontSize: 20, fontWeight: 500, color: "var(--moon)", marginTop: 12 }}>Let&rsquo;s do this one together</p>}

      <div className="b-split" style={{ marginTop: 18 }}>
        <div>
          {/* The question */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, minHeight: 92 }}>
            <h1 style={{ flex: 1, minWidth: 0, fontWeight: 600, lineHeight: 1.2, fontVariantNumeric: "tabular-nums", letterSpacing: item.type === "copy" ? "0.06em" : 0,
              fontSize: item.type === "spell" ? 30 : item.type === "copy" ? 64 : item.display.length > 22 ? 28 : item.display.length > 12 ? "clamp(32px, 8vw, 48px)" : "clamp(48px, 12vw, 76px)" }}>
              {item.type === "math" ? item.display : item.type === "copy" ? item.word : "Write the word you hear"}
            </h1>
            <button type="button" className="b-btn b-round kid-press" onClick={() => say(item)} aria-label="Hear it again"><Icon name="sound" size={28} /></button>
          </div>

          {/* The hint, after two misses: something to work it out with, not the answer. */}
          {hint && phase !== "trace" && phase !== "right" && (
            item.type === "math" ? (
              item.hint.kind === "dots" ? <div className="b-paper" style={{ padding: "18px 14px 6px", marginBottom: 14 }}><Counters {...item.hint} /></div> : null
            ) : (
              <div style={{ textAlign: "center", fontSize: 44, fontWeight: 600, letterSpacing: "0.3em", marginBottom: 12, color: "var(--mist)" }}>{item.word[0]}{"_".repeat(item.word.length - 1)}</div>
            )
          )}

          {/* Always on the page: what Buddy said, and what he read from the writing. */}
          <div style={{ display: "flex", alignItems: "center", gap: 14, minHeight: 74, margin: "4px 0 14px" }}>
            <Mascot mood={phase === "checking" ? "thinking" : phase === "right" ? "cheer" : "idle"} size={64} />
            <div aria-live="polite" style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 20, lineHeight: 1.3 }}>{caption}</div>
              {readBack && phase !== "writing" && <div style={{ fontSize: 18, color: "var(--mist)", marginTop: 2 }}>I read: <strong style={{ fontWeight: 600, color: "#fff", letterSpacing: "0.04em" }}>{readBack}</strong></div>}
            </div>
          </div>
        </div>

        <div>
          {/* The writing box */}
          <div className="b-pad" style={{ position: "relative", height: 260, borderRadius: 32, background: "var(--paper)", boxShadow: ring, overflow: "hidden", transition: "box-shadow 0.15s" }}>
            {/* A writing line, like ruled paper */}
            <div style={{ position: "absolute", left: 24, right: 24, bottom: 64, borderBottom: "3px dashed #D9CFBB", pointerEvents: "none" }} />
            {showAnswer && (
              <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", fontSize: item.type === "math" ? 150 : `min(130px, ${Math.round(150 / Math.max(3, answerOf(item).length))}vw)`, fontWeight: 600, color: "#DCD2C0", letterSpacing: "0.06em", pointerEvents: "none" }}>
                {answerOf(item)}
              </div>
            )}
            <canvas
              ref={pad.attach}
              aria-label="Write your answer here"
              onPointerDown={pad.down} onPointerMove={pad.move} onPointerUp={pad.up} onPointerCancel={pad.up}
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%", touchAction: "none", cursor: "crosshair" }}
            />
            {phase === "right" && <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none", color: "var(--moon)" }}><Icon name="star" size={140} /></div>}
          </div>

          {phase === "selfcheck" ? (
            <div className="b-row">
              <button type="button" className="b-btn b-grow kid-press" onClick={() => selfMark(false)}>Not yet</button>
              <button type="button" className="b-btn b-btn--go b-grow kid-press" onClick={() => selfMark(true)}>I got it</button>
            </div>
          ) : (
            <div className="b-row">
              <button type="button" className="b-btn kid-press" onClick={() => { if (timer.current) clearTimeout(timer.current); pad.clear(); }} disabled={phase === "checking" || phase === "right"}><Icon name="eraser" />Erase</button>
              <button type="button" className="b-btn b-btn--go b-grow kid-press" onClick={() => { if (timer.current) clearTimeout(timer.current); void check(true); }} disabled={phase === "checking" || phase === "right"}>{phase === "checking" ? "Looking" : "Check it"}</button>
            </div>
          )}
          {item.type === "math" && <div style={{ display: "flex", justifyContent: "center", marginTop: 14 }}><button type="button" className="b-btn b-btn--tool kid-press" onClick={() => openLesson(item.skill)}><Icon name="eye" size={22} />Teach me</button></div>}
        </div>
      </div>
    </div>
  );
}

/** Counters for a hint: rows of five, like a ten-frame; the last `crossed` are struck out for taking away. */
function Dots({ n, colour, crossed = 0 }: { n: number; colour: string; crossed?: number }) {
  if (n > 30) return null;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(5, clamp(15px, 4.4vw, 22px))", gap: "clamp(4px, 1.2vw, 6px)" }}>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} style={{ aspectRatio: "1", boxSizing: "border-box", borderRadius: "50%", background: i >= n - crossed ? "transparent" : colour, border: `3px solid ${colour}`, opacity: i >= n - crossed ? 0.45 : 1, position: "relative" }}>
          {i >= n - crossed && <span style={{ position: "absolute", left: -3, right: -3, top: "calc(50% - 1.5px)", borderTop: `3px solid ${colour}`, transform: "rotate(-45deg)" }} />}
        </span>
      ))}
    </div>
  );
}

/** Two groups to count for adding; one group with some struck out for taking away. */
export function Counters({ a, b, op }: { a: number; b: number; op: "+" | "-" }) {
  return (
    <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "clamp(8px, 2.5vw, 18px)", marginBottom: 12 }}>
      {op === "+" ? (
        <>
          <Dots n={a} colour="#3B82F6" />
          <span style={{ fontSize: 30, fontWeight: 600 }}>+</span>
          <Dots n={b} colour="#F28A3B" />
        </>
      ) : <Dots n={a} colour="#3B82F6" crossed={b} />}
    </div>
  );
}
