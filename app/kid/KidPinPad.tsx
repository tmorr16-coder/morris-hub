"use client";

// The keypad a six-year-old types a secret number into.
//
// Big round keys, four dots that fill as he types, no "submit" button: the
// fourth digit tries it. A wrong number shakes the dots and clears them. After
// a few wrong tries the keypad rests for a minute, then longer, and says to
// find a grown-up, because by then it probably is not him guessing.

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { unlockKidScreen } from "./actions";
import { Icon, Mascot, Night } from "../children/_components/KidUi";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"];

function wait(seconds: number): string {
  if (seconds >= 120) return `${Math.ceil(seconds / 60)} minutes`;
  return `${seconds} second${seconds === 1 ? "" : "s"}`;
}

export default function KidPinPad({ first, lockedSeconds }: { first: string; lockedSeconds: number }) {
  const router = useRouter();
  const [digits, setDigits] = useState("");
  const [shake, setShake] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [restUntil, setRestUntil] = useState<number | null>(() => (lockedSeconds > 0 ? Date.now() + lockedSeconds * 1000 : null));
  const [now, setNow] = useState(() => Date.now());
  const [pending, start] = useTransition();

  const resting = restUntil !== null && restUntil > now;
  const left = resting ? Math.ceil((restUntil! - now) / 1000) : 0;

  useEffect(() => {
    if (restUntil === null) return;
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= restUntil) { setRestUntil(null); setMessage(null); }
    }, 1000);
    return () => clearInterval(t);
  }, [restUntil]);

  function press(key: string) {
    if (pending || resting) return;
    if (key === "⌫") { setDigits((d) => d.slice(0, -1)); return; }
    if (!key || digits.length >= 4) return;
    const next = digits + key;
    setDigits(next);
    setMessage(null);
    if (next.length < 4) return;
    start(async () => {
      const r = await unlockKidScreen(next);
      if (r.ok) { router.refresh(); return; }
      setDigits("");
      if (r.error) { setMessage(r.error); return; }
      setShake(true);
      setTimeout(() => setShake(false), 450);
      if (r.lockedSeconds) {
        setRestUntil(Date.now() + r.lockedSeconds * 1000);
        setNow(Date.now());
        setMessage("Let's take a little break. If you forgot your number, ask a grown-up.");
      } else {
        setMessage("Not quite. Try again!");
      }
    });
  }

  // A real keyboard works too, for a grown-up testing it on a laptop.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") press("⌫");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <Night>
      <style>{`@keyframes kidShake{0%,100%{transform:translateX(0)}20%{transform:translateX(-14px)}40%{transform:translateX(14px)}60%{transform:translateX(-9px)}80%{transform:translateX(9px)}}
        .kid-door{display:grid;justify-items:center;align-content:center;gap:22px;min-height:calc(100dvh - 80px)} .kid-door .kid-hi{display:grid;justify-items:center;gap:14px;text-align:center}
        .kid-keys{display:grid;grid-template-columns:repeat(3,84px);gap:14px} .kid-keys button{width:84px;height:84px;border-radius:50%;font-size:34px;display:grid;place-items:center}
        @media (min-width:900px) and (max-height:1000px){.kid-door{grid-template-columns:1fr 1fr;gap:40px;align-items:center}.kid-door .b-owl{width:230px!important}}`}</style>
      <div className="kid-door">
        <div className="kid-hi">
          <Mascot size={150} mood={shake ? "thinking" : "idle"} />
          <h1 style={{ fontSize: 40, fontWeight: 600, lineHeight: 1.1 }}>Hi {first}!</h1>
          <p style={{ fontSize: 22, color: "var(--mist)" }}>Type your secret number</p>
          <div aria-label={`${digits.length} of 4 digits entered`} role="status" style={{ display: "flex", gap: 18, marginTop: 6, animation: shake ? "kidShake .45s ease" : undefined }}>
            {[0, 1, 2, 3].map((i) => <span key={i} style={{ width: 26, height: 26, borderRadius: "50%", background: i < digits.length ? "var(--moon)" : "var(--panel-2)", transition: "background .12s" }} />)}
          </div>
          <p aria-live="polite" style={{ minHeight: 54, fontSize: 19, maxWidth: 360, color: resting ? "var(--peach)" : "var(--mist)" }}>
            {message}{resting ? ` Try again in ${wait(left)}.` : ""}
          </p>
        </div>
        <div className="kid-keys" style={{ opacity: resting ? 0.35 : 1 }}>
          {KEYS.map((k, i) => k === "" ? <span key={i} /> : (
            <button key={i} type="button" className="b-key kid-press" onClick={() => press(k)} disabled={resting || pending} aria-label={k === "\u232b" ? "Delete" : k} style={k === "\u232b" ? { background: "none", color: "var(--mist)" } : undefined}>
              {k === "\u232b" ? <Icon name="back" size={32} /> : k}
            </button>
          ))}
        </div>
      </div>
    </Night>
  );
}
