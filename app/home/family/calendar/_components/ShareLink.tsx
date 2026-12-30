"use client";

import { useState, useSyncExternalStore } from "react";

/** A link with ways to pass it on: the phone's own share menu where there is one, and copy. */
export default function ShareLink({ url, title, text }: { url: string; title: string; text?: string }) {
  const native = useSyncExternalStore(() => () => {}, () => typeof navigator.share === "function", () => false);
  const [msg, setMsg] = useState("");
  const copy = async () => { try { await navigator.clipboard.writeText(url); setMsg("Copied."); } catch { setMsg("Select the link and copy it."); } };
  const send = async () => { try { await navigator.share({ title, text, url }); } catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) setMsg("Sharing didn’t open. Copy the link instead."); } };
  return (
    <div className="stack" style={{ gap: 10 }}>
      <label className="field-lg field-lg--sm">Link<input readOnly value={url} onFocus={(e) => e.target.select()} /></label>
      <div className="two-up">
        {native && <button type="button" className="btn2 btn2--primary" onClick={send}>Send it</button>}
        <button type="button" className={native ? "btn2" : "btn2 btn2--primary"} onClick={copy}>Copy link</button>
      </div>
      <p className="ios-subhead" role="status">{msg}</p>
    </div>
  );
}
