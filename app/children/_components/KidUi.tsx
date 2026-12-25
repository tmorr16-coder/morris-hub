"use client";

// The pieces of the child's screens: Buddy, the icons, the level bar, the rows
// and tiles, and the celebration. The look itself lives in buddy.css.
//
// The model is still a character who talks to you and one obvious thing to do
// next. A six-year-old reads slowly, so every piece says what it is with a
// picture first and at most three or four words.

import type { CSSProperties, ReactNode } from "react";
import localFont from "next/font/local";
import "./buddy.css";

/** Round and friendly, with open letters a new reader can tell apart. Kept in the app so nothing is fetched. */
const fredoka = localFont({ src: "../_fonts/fredoka.woff2", weight: "300 700", display: "swap" });

/** The whole-screen frame every one of the child's pages sits in. */
export function Night({ children, work = false }: { children: ReactNode; work?: boolean }) {
  return <main className={`buddy ${fredoka.className}`}><div className={work ? "buddy-in buddy-in--work" : "buddy-in"}>{children}</div></main>;
}

// ── Icons ───────────────────────────────────────────────────────────────────
// One hand for all of them: solid, round-cornered shapes on a 24 grid.
const L = (d: string, w = 2.6) => <path d={d} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />;
const F = (d: string) => <path d={d} fill="currentColor" stroke="currentColor" strokeWidth={1.2} strokeLinejoin="round" />;
const ICONS = {
  star: F("M12 2.6l2.9 6 6.5.8-4.8 4.5 1.3 6.5-5.9-3.2-5.900 3.200 1.300-6.500L2.600 9.400l6.500-.8z"),
  sound: <>{F("M4 9.500h3.200L12 5.500v13l-4.800-4H4z")}{L("M15.500 9.200a4 4 0 0 1 0 5.600M18.200 6.500a7.800 7.800 0 0 1 0 11", 2.2)}</>,
  pencil: F("M4 20l1-4.600L15.800 4.600a1.600 1.600 0 0 1 2.300 0l1.300 1.300a1.600 1.600 0 0 1 0 2.300L8.600 19z"),
  mic: <><rect x={8.500} y={3} width={7} height={11.500} rx={3.500} fill="currentColor" />{L("M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3", 2.2)}</>,
  stop: <rect x={6} y={6} width={12} height={12} rx={3} fill="currentColor" />,
  pause: <><rect x={6.500} y={5} width={4} height={14} rx={1.800} fill="currentColor" /><rect x={13.500} y={5} width={4} height={14} rx={1.800} fill="currentColor" /></>,
  check: L("M5 12.800l4.600 4.500L19 7.500", 3.2),
  close: L("M7 7l10 10M17 7L7 17", 3),
  back: L("M14.500 5.500L8 12l6.500 6.500", 3),
  next: L("M9.500 5.500L16 12l-6.500 6.500", 3),
  eraser: <>{F("M9 19l-4.700-4.700a1.500 1.500 0 0 1 0-2.100l7.900-7.900a1.500 1.500 0 0 1 2.100 0l5.400 5.400a1.500 1.500 0 0 1 0 2.100L12.500 19z")}{L("M9 20.500h11", 2)}</>,
  eye: <>{L("M2.800 12S6 6 12 6s9.200 6 9.200 6-3.200 6-9.200 6-9.200-6-9.200-6z", 2.2)}<circle cx={12} cy={12} r={3} fill="currentColor" /></>,
  numbers: L("M8 4v8M4 8h8M14 16h7M14 5.500l5 5M19 5.500l-5 5M5 15l4 5M9 15l-4 5", 2.4),
  book: F("M3 5.500C6 4 9.500 4.400 11.300 6v13C9.500 17.600 6 17.200 3 18.500zM21 5.500C18 4 14.500 4.400 12.700 6v13c1.800-1.400 5.300-1.800 8.300-.5z"),
  letters: L("M3 18l4-12 4 12M4.400 14h5.200M20.500 10v8M20.500 14a3.300 3.800 0 1 1-6.600 0 3.300 3.800 0 1 1 6.600 0", 2.3),
  scroll: <>{F("M6 3.500h12a2 2 0 0 1 2 2v13l-3.500 2-3-2-3 2-3-2-3.500 2v-15a2 2 0 0 1 2-2z")}<path d="M12 7v8M9.200 9.600h5.600" stroke="var(--panel, #28346F)" strokeWidth={2.2} strokeLinecap="round" /></>,
  paw: <><ellipse cx={12} cy={16} rx={5} ry={4.300} fill="currentColor" /><circle cx={5.500} cy={11.500} r={2.200} fill="currentColor" /><circle cx={9.400} cy={7} r={2.300} fill="currentColor" /><circle cx={14.600} cy={7} r={2.300} fill="currentColor" /><circle cx={18.500} cy={11.500} r={2.200} fill="currentColor" /></>,
  chat: F("M5 4h14a2.500 2.500 0 0 1 2.500 2.500v8A2.500 2.500 0 0 1 19 17h-6l-5 4v-4H5a2.500 2.500 0 0 1-2.500-2.500v-8A2.500 2.500 0 0 1 5 4z"),
  flame: F("M12 2.500c.6 3.600 5.800 5.600 5.800 11a5.800 5.800 0 0 1-11.600 0c0-2.300 1.100-3.700 2.300-5 .3 1.400.9 2.100 1.700 2.500C10.500 8.500 10.300 5.500 12 2.500z"),
  target: <>{L("M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", 2.4)}<circle cx={12} cy={12} r={4} fill="currentColor" /></>,
} satisfies Record<string, ReactNode>;
export type IconName = keyof typeof ICONS;
export function Icon({ name, size = 26, style }: { name: IconName; size?: number; style?: CSSProperties }) {
  return <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" style={style}>{ICONS[name]}</svg>;
}

/** Stars earned, counted out. */
export function Stars({ n, size = 20 }: { n: number; size?: number }) {
  return <span role="img" aria-label={`${n} star${n === 1 ? "" : "s"}`} style={{ display: "inline-flex", gap: 2, color: "var(--moon)" }}>{Array.from({ length: Math.min(5, n) }, (_, i) => <Icon key={i} name="star" size={size} />)}</span>;
}

// ── Levels ──────────────────────────────────────────────────────────────────
// Stars were a number that only went up. A level turns them into somewhere to
// get to: ten stars a level, each with a name, and a bar that fills.
const LEVELS = [
  { name: "Egg" }, { name: "Hatchling" }, { name: "Chick" },
  { name: "Owlet" }, { name: "Flyer" }, { name: "Explorer" },
  { name: "Star Finder" }, { name: "Moon Scout" }, { name: "Rocket Owl" },
  { name: "Wise Owl" },
];
export const STARS_PER_LEVEL = 10;
export function levelFor(totalStars: number) {
  const safe = Math.max(0, Math.floor(totalStars || 0));
  const index = Math.min(LEVELS.length - 1, Math.floor(safe / STARS_PER_LEVEL));
  const top = index === LEVELS.length - 1;
  const into = top ? STARS_PER_LEVEL : safe - index * STARS_PER_LEVEL;
  return { number: index + 1, ...LEVELS[index], into, need: STARS_PER_LEVEL, toGo: top ? 0 : STARS_PER_LEVEL - into, next: top ? null : LEVELS[index + 1] };
}

export function LevelBar({ stars, streak }: { stars: number; streak: number }) {
  const lv = levelFor(stars);
  return (
    <>
      <div className="b-level">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
          <strong style={{ fontWeight: 600, fontSize: 20 }}>{lv.name}</strong>
          <span style={{ fontSize: 16, color: "var(--mist)" }}>{lv.next ? `${lv.toGo} to ${lv.next.name}` : "Top level!"}</span>
        </div>
        <div className="b-bar" role="progressbar" aria-valuemin={0} aria-valuemax={lv.need} aria-valuenow={lv.into} aria-label={`Level ${lv.number} progress`}><i style={{ width: `${(lv.into / lv.need) * 100}%` }} /></div>
      </div>
      <span className="b-stat" aria-label={`${stars} stars`}><Icon name="star" size={30} style={{ color: "var(--moon)" }} />{stars}</span>
      {streak > 0 && <span className="b-stat" aria-label={`${streak} day${streak === 1 ? "" : "s"} in a row`}><Icon name="flame" size={28} style={{ color: "var(--peach)" }} />{streak}</span>}
    </>
  );
}

// ── Buddy ───────────────────────────────────────────────────────────────────
export type Mood = "idle" | "talking" | "listening" | "thinking" | "cheer";

/** Buddy himself. He blinks, his beak moves when he talks, and he looks up to think. */
export function Mascot({ mood = "idle", size }: { mood?: Mood; size?: number }) {
  return (
    <svg className="b-owl" data-mood={mood} aria-hidden viewBox="-14 0 228 226" style={size ? { width: size } : undefined}>
      <g className="body">
        <path className="wing wing-l" d="M30 100C2 124 8 172 34 184C46 158 46 124 30 100Z" fill="#E07A2C" />
        <path className="wing wing-r" d="M170 100C198 124 192 172 166 184C154 158 154 124 170 100Z" fill="#E07A2C" />
        <path d="M44 62L36 16Q36 10 42 13L84 38ZM156 62L164 16Q164 10 158 13L116 38Z" fill="#E07A2C" />
        <ellipse cx={100} cy={120} rx={74} ry={88} fill="#FF9A4D" />
        <ellipse cx={100} cy={150} rx={46} ry={50} fill="#FFE3C2" />
        <path d="M82 142q6 7 12 0M106 142q6 7 12 0M94 160q6 7 12 0M76 160q6 7 12 0M112 160q6 7 12 0" stroke="#F2B27C" strokeWidth={4} strokeLinecap="round" fill="none" />
        {[72, 128].map((x) => (
          <g key={x}>
            <circle cx={x} cy={86} r={29} fill="#fff" />
            <g className="pupil" style={{ transition: "transform .25s" }}><circle cx={x} cy={87} r={13} fill="#1B2559" /><circle cx={x + 4.500} cy={82} r={4.500} fill="#fff" /></g>
            <circle className="lid" cx={x} cy={86} r={29.500} fill="#F28A3B" />
          </g>
        ))}
        <path className="beak-low" d="M92 112h16l-8 12z" fill="#D99A1E" />
        <path d="M87 103Q100 96 113 103L100 119Z" fill="#FFD24A" />
        <path d="M76 206v10M87 207v11M113 207v11M124 206v10" stroke="#FFD24A" strokeWidth={7} strokeLinecap="round" />
      </g>
    </svg>
  );
}

// ── Today's jobs ────────────────────────────────────────────────────────────
// A short list, top to bottom. The next one is on paper; finished ones step
// back. Nothing is locked: a child who wants the third one first can have it.
export function JobRow({ icon, label, state, stars = 0, onTap }: { icon: IconName; label: string; state: "done" | "now" | "later"; stars?: number; onTap?: () => void }) {
  const inner = (
    <>
      <Icon name={state === "done" ? "check" : icon} size={28} style={{ color: state === "done" ? "var(--mint)" : state === "now" ? "#E07A2C" : "var(--moon)" }} />
      <span>{label}</span>
      {state === "done" ? (stars > 0 ? <Stars n={stars} /> : <small>Done</small>) : state === "now" ? <small>Next</small> : <Icon name="next" size={20} style={{ color: "var(--mist)" }} />}
    </>
  );
  const cls = `b-job${state === "now" ? " b-job--now" : state === "done" ? " b-job--done" : ""}`;
  return <li>{onTap ? <button type="button" className={`${cls} kid-press`} onClick={onTap}>{inner}</button> : <div className={cls}>{inner}</div>}</li>;
}

export function Tile({ icon, label, tone, onTap }: { icon: IconName; label: string; tone: string; onTap: () => void }) {
  return <button type="button" className="b-tile kid-press" style={{ "--c": `var(--${tone})` } as CSSProperties} onClick={onTap}><Icon name={icon} size={36} />{label}</button>;
}

/** Hear it again. */
export function SoundButton({ onTap, label = "Hear it again" }: { onTap: () => void; label?: string }) {
  return <button type="button" className="b-btn b-round kid-press" style={{ background: "var(--ink)", color: "#fff" }} onClick={onTap} aria-label={label}><Icon name="sound" size={28} /></button>;
}

// ── Celebration ─────────────────────────────────────────────────────────────
const FALL = ["#FFD24A", "#FFB27A", "#8FE3C0", "#FFB6D0", "#A9D2FF"];
export function Confetti() {
  return (
    <div className="b-fall" aria-hidden>
      {Array.from({ length: 22 }, (_, i) => (
        <span key={i} style={{ position: "absolute", left: `${(i * 37) % 100}%`, top: 0, color: FALL[i % FALL.length], animation: `b-fall ${1.5 + ((i * 13) % 10) / 10}s linear ${((i * 11) % 6) / 10}s both` }}><Icon name="star" size={18 + ((i * 7) % 18)} style={{ position: "static" }} /></span>
      ))}
    </div>
  );
}

/** Marks along the top of a run of questions: which one you are on, which are behind you. */
export function StepDots({ total, at }: { total: number; at: number }) {
  const shown = Math.min(total, 14);
  return (
    <div className="b-dots" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={at} aria-label={`Number ${Math.min(at + 1, total)} of ${total}`}>
      {Array.from({ length: shown }, (_, i) => { const idx = Math.round((i / Math.max(1, shown - 1)) * (total - 1)); return <i key={i} data-s={idx < at ? "done" : idx === at ? "at" : undefined} />; })}
    </div>
  );
}
