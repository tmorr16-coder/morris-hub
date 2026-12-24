"use client";

// The scripture finder. A sermon starts with a passage, so this is built to
// land on one in a few keystrokes: shorthand, several at once, books and
// chapters to tap, or a few remembered words.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BOOKS, bookMatches, chapterCount, fromKey, parsePassage, parsePassages, passageHref, passageKey, passageLabel, splitTail, verseCount, type Passage,
} from "@/lib/scripture";
import { searchWords } from "@/lib/scripture-text";
import { PassageList, PassageText } from "./PassageCard";

const RECENT = "scripture:recent";
export function rememberPassages(list: Passage[]) {
  try {
    const old: string[] = JSON.parse(localStorage.getItem(RECENT) ?? "[]");
    localStorage.setItem(RECENT, JSON.stringify([...new Set([...list.map(passageKey), ...old])].slice(0, 6)));
  } catch { /* storage off: no recents, nothing else lost */ }
}
const joined = (l: Passage[]) => l.map(passageLabel).join(", ");
export const notesHref = (l: Passage[]) => `/bible/sermons/new?p=${l.map(passageKey).join(",")}`;

function Grid({ count, onPick, label }: { count: number; onPick: (n: number) => void; label: string }) {
  return (
    <div className="num-grid" role="group" aria-label={label}>
      {Array.from({ length: count }, (_, i) => <button key={i} type="button" onClick={() => onPick(i + 1)}>{i + 1}</button>)}
    </div>
  );
}

export function ScriptureFinder({ autoFocus = false, label = "Find a scripture" }: { autoFocus?: boolean; label?: string }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [recent, setRecent] = useState<Passage[]>([]);
  const [words, setWords] = useState<{ q: string; hits: Passage[]; total: number; error?: boolean } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  /* eslint-disable react-hooks/set-state-in-effect -- storage can only be read after mount */
  useEffect(() => {
    try { setRecent((JSON.parse(localStorage.getItem(RECENT) ?? "[]") as string[]).map(fromKey).filter((p): p is Passage => !!p)); } catch { /* none */ }
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const { head, tail } = useMemo(() => splitTail(q), [q]);
  const all = useMemo(() => parsePassages(q), [q]);
  const several = all.found.length > 1 && !all.unknown.length ? all.found : null;
  const earlier = useMemo(() => (head ? parsePassages(head).found : []), [head]);
  const t = tail.trim();
  const one = t ? parsePassage(t) : null;
  // Still naming a book: no chapter number typed yet ("1 co", "roman")
  const books = t && !/\d\s*$/.test(t.replace(/^[1-3]\s*/, "")) ? bookMatches(t) : [];
  const theBook = books.length === 1 || (books.length > 0 && BOOKS[books[0]].name.toLowerCase() === t.toLowerCase()) || /^psalm$/i.test(t) ? books[0] : undefined;
  const wordy = !several && !one && books.length === 0 && t.length > 2 && !/\d/.test(t);

  useEffect(() => {
    if (!wordy) return;
    let live = true;
    const timer = setTimeout(() => {
      searchWords(t).then((r) => { if (live) setWords({ q: t, ...r }); }, () => { if (live) setWords({ q: t, hits: [], total: 0, error: true }); });
    }, 350);
    return () => { live = false; clearTimeout(timer); };
  }, [t, wordy]);

  const set = (text: string, focus = true) => { setQ(head + text); if (focus) input.current?.focus(); };
  const drop = (p: Passage) => {
    const kept = (several ?? earlier).filter((x) => passageKey(x) !== passageKey(p));
    setQ(several ? joined(kept) : kept.length ? `${joined(kept)}, ${tail}` : tail);
  };
  const another = () => { setQ(`${q.trim().replace(/[,;]$/, "")}, `); input.current?.focus(); };

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (several) { rememberPassages(several); input.current?.blur(); return; }
    if (head) return;
    if (one) { rememberPassages([one]); router.push(passageHref(one)); }
    else if (theBook !== undefined) set(`${BOOKS[theBook].name} `);
    else if (books.length) set(`${BOOKS[books[0]].name} `);
  }

  const notes = (l: Passage[], primary = true) => (
    <Link href={notesHref(l)} onClick={() => rememberPassages(l)} className={`btn2${primary ? " btn2--primary" : ""}`}>
      {l.length > 1 ? `Take notes on these ${l.length}` : "Take notes"}
    </Link>
  );

  return (
    <form onSubmit={submit} className="stack">
      <label className="field-lg">
        <span>{label}</span>
        <input
          ref={input} value={q} onChange={(e) => setQ(e.target.value)} autoFocus={autoFocus}
          autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="go"
          placeholder="rom 8 28, john 3 16"
        />
      </label>

      {!q.trim() && recent.length > 0 && (
        <div className="chip-row" aria-label="Recent">
          {recent.map((p) => <button key={passageKey(p)} type="button" className="ios-chip" onClick={() => setQ(passageLabel(p))}>{passageLabel(p)}</button>)}
        </div>
      )}

      {several ? (
        <>
          <PassageList passages={several} onRemove={drop} />
          {notes(several)}
          <button type="button" className="text-btn" onClick={another}>Add another scripture</button>
        </>
      ) : (
        <>
          <PassageList passages={earlier} onRemove={drop} />
          {head && !t && <p className="ios-subhead" style={{ color: "var(--ios-label-2)" }}>Type the next scripture.</p>}
          {theBook !== undefined ? (
            <>
              <p className="ios-headline">{BOOKS[theBook].name}: choose a chapter</p>
              <Grid label="Chapters" count={chapterCount(theBook)} onPick={(n) => set(`${BOOKS[theBook].name} ${n}`, false)} />
            </>
          ) : books.length > 0 ? (
            <div className="chip-row">{books.map((b) => <button key={b} type="button" className="ios-chip" onClick={() => set(`${BOOKS[b].name} `)}>{BOOKS[b].name}</button>)}</div>
          ) : one ? (
            <div className="ios-list stack" style={{ margin: 0, padding: 16 }}>
              <span className="ios-headline">{passageLabel(one)}</span>
              {one.v > 0 && <div style={{ maxHeight: 230, overflowY: "auto" }}><PassageText passage={one} /></div>}
              <div className="two-up">
                <Link className="btn2" href={passageHref(one)} onClick={() => rememberPassages([one])}>Open chapter</Link>
                <button type="button" className="btn2" onClick={another}>Add another</button>
              </div>
              {notes([one])}
              {!one.v && (
                <>
                  <span className="ios-headline">Or go to a verse</span>
                  <Grid label="Verses" count={verseCount(one.b, one.c)} onPick={(n) => set(`${passageLabel(one)}:${n}`, false)} />
                </>
              )}
            </div>
          ) : t && /\d/.test(t) ? (
            <p className="ios-subhead">I don’t recognize that one. Try something like “rom 8 28”.</p>
          ) : wordy ? (
            words?.q === t ? (
              words.error ? <p className="ios-subhead">The search didn’t load. Check your connection.</p>
              : words.hits.length ? (
                <>
                  <div className="ios-list" style={{ margin: 0 }}>
                    {words.hits.map((p) => (
                      <button key={passageKey(p)} type="button" className="ios-cell" onClick={() => set(passageLabel(p), false)}>
                        <span className="ios-cell-body"><span className="ios-cell-title" style={{ fontWeight: 600 }}>{passageLabel(p)}</span><PassageText passage={p} clamp /></span>
                      </button>
                    ))}
                  </div>
                  {words.total > words.hits.length && <Link className="text-btn" href={`/bible/search?q=${encodeURIComponent(t)}`}>{words.total.toLocaleString("en-US")} verses have those words. Search them all</Link>}
                </>
              ) : <p className="ios-subhead">No verse has all of those words. Try fewer, or the older spelling, like “loveth”.</p>
            ) : <p className="ios-subhead" aria-live="polite">Looking for those words…</p>
          ) : null}
        </>
      )}
    </form>
  );
}
