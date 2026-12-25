"use client";

// Setting up the child's iPad. This screen is for the grown-up, once.
//
// The code comes from the child's page on a parent's phone (Children → the
// child → iPad → "Set up an iPad"). Entering it here gives this iPad its own
// key; the child's PIN does the rest from then on.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { pairThisDevice } from "./actions";
import { Mascot, Night } from "../children/_components/KidUi";

export default function KidPair({ initialCode }: { initialCode: string }) {
  const router = useRouter();
  const [code, setCode] = useState(initialCode);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    // The button is never greyed out: a disabled button with no reason read
    // as broken. Tapping it without a code says where the code comes from.
    if (code.replace(/[^A-Za-z0-9]/g, "").length < 8) {
      setError("First make a code on your phone: open your child's page, tap their iPad section, then “Set up an iPad”. Type the 8-character code here.");
      return;
    }
    start(async () => {
      const r = await pairThisDevice(code);
      if (r.ok) { router.replace("/kid"); router.refresh(); return; }
      setError(r.error ?? "That didn't work. Try again.");
    });
  }

  return (
    <Night>
      <form onSubmit={submit} style={{ width: "100%", maxWidth: 440, minHeight: "calc(100dvh - 80px)", margin: "0 auto", display: "grid", gap: 16, alignContent: "center" }}>
        <Mascot size={110} />
        <h1 style={{ fontSize: 34, fontWeight: 600, lineHeight: 1.1 }}>Set up this iPad</h1>
        <p style={{ fontSize: 18, color: "var(--mist)" }}>
          For a grown-up. On your phone, open your child&rsquo;s page in Morris, tap <strong>iPad</strong>, then <strong>Set up an iPad</strong>. Type the code it shows here.
        </p>
        <label htmlFor="pair-code" style={{ fontSize: 17, fontWeight: 500 }}>Setup code</label>
        <input
          id="pair-code"
          className="b-field"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="ABCD-2345"
          autoCapitalize="characters"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          inputMode="text"
          maxLength={9}
          style={{ fontSize: 32, fontWeight: 500, letterSpacing: "0.1em", textAlign: "center" }}
        />
        {error && <p role="alert" style={{ color: "var(--ios-red)", fontSize: 17 }}>{error}</p>}
        <button type="submit" className="b-btn b-btn--go kid-press" disabled={pending}>{pending ? "Setting up" : "Set up this iPad"}</button>
        <p style={{ fontSize: 16, color: "var(--mist)" }}>
          After this, add this page to the Home Screen: tap Share, then <strong>Add to Home Screen</strong>. Your child opens it and types their 4-digit number. No account sign-in happens on this iPad.
        </p>
      </form>
    </Night>
  );
}
