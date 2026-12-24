"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { passageHref, passageKey, passageLabel, type Passage } from "@/lib/scripture";
import { passageText } from "@/lib/scripture-text";

/** The words of a passage, fetched when shown. */
export function PassageText({ passage, clamp }: { passage: Passage; clamp?: boolean }) {
  const key = passageKey(passage);
  const [state, setState] = useState<{ key: string; text: string; failed?: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    passageText(passage).then(
      (text) => { if (live) setState({ key, text }); },
      () => { if (live) setState({ key, text: "This didn’t load. Check your connection.", failed: true }); },
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands for the passage
  }, [key]);
  const ready = state?.key === key;
  return <span className={`scripture${clamp ? " scripture--clamp" : ""}${ready ? "" : " ios-tile-pending"}`}>{ready ? state.text : "Loading…"}</span>;
}

/** A row per passage. Tapping opens the chapter at that verse. */
export function PassageList({ passages, onRemove }: { passages: Passage[]; onRemove?: (p: Passage) => void }) {
  if (!passages.length) return null;
  return (
    <div className="ios-list" style={{ margin: 0 }}>
      {passages.map((p) => (
        <div key={passageKey(p)} className="ios-cell passage-row">
          <Link href={passageHref(p)} className="ios-cell-body" style={{ color: "inherit" }}>
            <span className="ios-cell-title" style={{ fontWeight: 600 }}>{passageLabel(p)}</span>
            <PassageText passage={p} clamp />
          </Link>
          {onRemove && (
            <button type="button" className="text-btn text-btn--danger" onClick={() => onRemove(p)} aria-label={`Remove ${passageLabel(p)}`}>Remove</button>
          )}
        </div>
      ))}
    </div>
  );
}
