"use client";

import { BOOKS } from "@/lib/scripture";
import { loadBook } from "@/lib/scripture-text";
import { useState, useRef, useCallback, useEffect } from "react";
import type { SVGProps } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import type { BibleChapter, BibleVerse, BibleVersion } from "@/lib/bible-api";
import { bookById } from "@/lib/bible-api";
import { useReadAloud } from "@/hooks/useReadAloud";
import { setActiveReadingSession, clearActiveReadingSession } from "@/lib/active-reading-session";
import { Icons } from "@/components/ios";

interface Props {
  book: { id: string; name: string; chapters: number; testament: "OT" | "NT" };
  chapterNum: number;
  chapterData: BibleChapter | null;
  version: BibleVersion;
  allVersions: BibleVersion[];
  prevChapter: number | null;
  nextChapter: number | null;
  userId: string;
  initialHighlights: any[];
  initialBookmarks: any[];
  initialNotes: any[];
  bibleId: string;
  nextReadingHref?: string | null;
  nextReadingLabel?: string | null;
  /** Ordered readings AFTER the current one, for hands-free auto-continue. */
  upcomingReadings?: { bookId: string; chapter: number; label: string }[];
}

const HIGHLIGHT_COLORS = [
  { key: "yellow", label: "Gold",  bg: "rgba(184,138,46,0.22)",  dot: "#B88A2E" },
  { key: "blue",   label: "Blue",  bg: "rgba(59,92,127,0.18)",   dot: "#3B5C7F" },
  { key: "green",  label: "Green", bg: "rgba(74,107,58,0.18)",   dot: "#4A6B3A" },
  { key: "pink",   label: "Rose",  bg: "rgba(154,59,90,0.18)",   dot: "#9A3B5A" },
];

// ── Inline SF-style glyphs (24×24, currentColor) ─────────────
const strokeSvg = (p: SVGProps<SVGSVGElement>) => ({
  viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const,
  width: "1em", height: "1em", "aria-hidden": true, ...p,
});
const PlayIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="1em" height="1em" aria-hidden {...p}>
    <path d="M7 5.3v13.4a1 1 0 0 0 1.5.87l11-6.7a1 1 0 0 0 0-1.74l-11-6.7A1 1 0 0 0 7 5.3Z" />
  </svg>
);
const PauseIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...strokeSvg(p)}><path d="M8.5 5v14M15.5 5v14" /></svg>
);
const StopIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="currentColor" width="1em" height="1em" aria-hidden {...p}>
    <rect x="6" y="6" width="12" height="12" rx="2.5" />
  </svg>
);
const BookmarkIcon = (p: SVGProps<SVGSVGElement>) => (
  <svg {...strokeSvg(p)}><path d="M6.5 4h11a1 1 0 0 1 1 1v15l-6.5-4-6.5 4V5a1 1 0 0 1 1-1Z" /></svg>
);

/** The King James text that ships with the app. */
async function builtInKjv(book: { id: string; name: string }, chapter: number): Promise<BibleChapter | null> {
  const verses = (await loadBook(BOOKS.findIndex((x) => x.id === book.id))).t[chapter - 1];
  if (!verses) return null;
  const base = `${book.id}.${chapter}`;
  return {
    id: base, bookId: book.id, number: String(chapter), reference: `${book.name} ${chapter}`,
    verses: verses.map((text, i) => ({ id: `${base}.${i + 1}`, reference: `${book.name} ${chapter}:${i + 1}`, number: i + 1, text })),
  };
}

export default function ChapterReader({
  book: bookProp, chapterNum: chapterNumProp, chapterData: chapterDataProp, version, allVersions,
  prevChapter, nextChapter, userId, initialHighlights, initialBookmarks, initialNotes, bibleId,
  upcomingReadings = [],
}: Props) {
  const router = useRouter();
  const db = createClient() as any;

  // ── Displayed chapter is STATE so read-aloud can advance it in place ──
  // Auto-continue swaps the chapter without remounting the audio player.
  const [book, setBook] = useState(bookProp);
  const [chapterNum, setChapterNum] = useState(chapterNumProp);
  const [chapterData, setChapterData] = useState(chapterDataProp);

  // Refs mirror the displayed chapter so the async onend handler always reads
  // the freshest chapter (state updates are async / the utterance closure is stale).
  const bookRef = useRef(book);
  const chapterNumRef = useRef(chapterNum);
  const chapterDataRef = useRef(chapterData);
  const queueIdxRef = useRef(0);

  // Latest speakFrom, so the recursive auto-continue call isn't a stale closure.
  const speakFromRef = useRef<(startIdx: number) => void>(() => {});

  // ── Core state ────────────────────────────────────────────
  const [highlights, setHighlights] = useState<Record<string, string>>(
    Object.fromEntries(initialHighlights.map((h) => [h.verse_id, h.color]))
  );
  const [bookmarked, setBookmarked] = useState(initialBookmarks.length > 0);
  const [notes, setNotes] = useState<Record<number, string>>(
    Object.fromEntries(initialNotes.map((n) => [n.verse_start ?? 0, n.content]))
  );
  const [selectedVerse, setSelectedVerse] = useState<BibleVerse | null>(null);
  const [noteText, setNoteText] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  // MAI cloud voice, with exact scripture text and cancellable playback.
  const audio = useReadAloud();
  const { paused, rate: speechRate, setRate: setSpeechRate } = audio;
  const [advancing, setAdvancing] = useState(false);
  const speaking = audio.speaking || advancing;
  const [readingVerseIdx, setReadingVerseIdx] = useState<number | null>(null);
  const [continuationError, setContinuationError] = useState<string | null>(null);
  const readingGeneration = useRef(0);

  useEffect(() => () => { readingGeneration.current++; }, []);

  // The text service can be down, or the translation not licensed here. The King
  // James text ships with the app, so show that rather than an empty page.
  const [fellBack, setFellBack] = useState(false);
  const fellBackRef = useRef(false);
  useEffect(() => {
    if (chapterDataProp) return;
    let live = true;
    builtInKjv(bookProp, chapterNumProp).then((data) => {
      if (!live || !data) return;
      chapterDataRef.current = data; fellBackRef.current = true; setChapterData(data); setFellBack(true);
    }, () => { /* offline too: the message below stays */ });
    return () => { live = false; };
  }, [chapterDataProp, bookProp, chapterNumProp]);

  // "/bible/read/ROM/8#v28" opens at the verse. The browser can't do this by
  // itself: the text arrives after the page, and it scrolls inside a container.
  // That verse, or the last one tapped or heard, is where reading aloud begins.
  const [startVerse, setStartVerse] = useState<number | null>(null);
  const loadedId = chapterData?.id;
  useEffect(() => {
    const m = window.location.hash.match(/^#v(\d{1,3})$/);
    if (!loadedId || !m) return;
    document.getElementById(`v${m[1]}`)?.scrollIntoView({ block: "center" });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the server never sees the part after #
    setStartVerse(Number(m[1]));
  }, [loadedId]);
  const startIdx = Math.max(0, chapterData?.verses.findIndex((v) => v.number === startVerse) ?? 0);

  const speakFrom = useCallback((startIdx: number) => {
    const data = chapterDataRef.current;
    if (!data) return;
    const gen = ++readingGeneration.current;
    setContinuationError(null);
    setAdvancing(false);
    const parts = data.verses.slice(startIdx).map((v, i) => ({ text: v.text, index: startIdx + i }));
    // The chapter label is separate from scripture, never inserted into a verse.
    const from = data.verses[startIdx]?.number ?? 1;
    const title = bookRef.current.id === "PSA" ? `Psalm ${chapterNumRef.current}` : `${bookRef.current.name} chapter ${chapterNumRef.current}`;
    parts.unshift({ text: from > 1 ? `${title}, verse ${from}.` : `${title}.`, index: startIdx });
    const session = { bookId: bookRef.current.id, chapter: chapterNumRef.current, bibleId, label: `${bookRef.current.name} ${chapterNumRef.current}` };
    const heard = (idx: number) => {
      setReadingVerseIdx(idx);
      const n = data.verses[idx]?.number ?? 1;
      setStartVerse(n); // stopping, or changing translation, carries on from here
      setActiveReadingSession({ ...session, label: `${session.label}:${n}`, verse: n });
    };
    heard(startIdx);
    audio.speakParts(parts, heard, () => {
      const queueIndex = queueIdxRef.current;
      const next = upcomingReadings[queueIndex];
      if (!next) { setReadingVerseIdx(null); clearActiveReadingSession(); return; }
      setAdvancing(true);
      // Already on the built-in King James: stay on it rather than change voice mid-passage.
      (fellBackRef.current ? builtInKjv(bookById(next.bookId) ?? bookRef.current, next.chapter) : fetch(`/api/bible/chapter?bibleId=${encodeURIComponent(bibleId)}&bookId=${encodeURIComponent(next.bookId)}&chapter=${next.chapter}`)
        .then((r) => r.ok ? r.json() : null))
        .then((nextData: BibleChapter | null) => {
          if (gen !== readingGeneration.current) return;
          setAdvancing(false);
          if (!nextData?.verses?.length) { setContinuationError("The next chapter could not load. Your place is saved."); return; }
          queueIdxRef.current = queueIndex + 1;
          const nextBook = bookById(next.bookId) ?? bookRef.current;
          bookRef.current = nextBook;
          chapterNumRef.current = next.chapter;
          chapterDataRef.current = nextData;
          setBook(nextBook); setChapterNum(next.chapter); setChapterData(nextData); setStartVerse(null);
          window.history.replaceState(null, "", `/bible/read/${next.bookId}/${next.chapter}?v=${encodeURIComponent(bibleId)}`);
          speakFromRef.current(0);
        })
        .catch(() => {
          if (gen !== readingGeneration.current) return;
          setAdvancing(false);
          setContinuationError("The next chapter could not load. Your place is saved.");
        });
    });
  }, [audio.speakParts, upcomingReadings, bibleId]);

  useEffect(() => { speakFromRef.current = speakFrom; }, [speakFrom]);

  const pauseResume = () => paused ? audio.resume() : audio.pause();
  const stopSpeaking = () => {
    readingGeneration.current++;
    audio.stop(); setAdvancing(false); setReadingVerseIdx(null);
    clearActiveReadingSession();
  };

  // Keep the place, the plan and the verse; change only the words.
  const chooseVersion = (id: string) => {
    stopSpeaking();
    const q = new URLSearchParams(window.location.search);
    q.delete("bibleId"); q.set("v", id);
    router.push(`/bible/read/${book.id}/${chapterNum}?${q}${startVerse ? `#v${startVerse}` : ""}`);
    // Remembered, so the next verse opened from a sermon or a search uses it too.
    void db.schema("bible").from("user_preferences").upsert({ user_id: userId, preferred_bible_id: id, updated_at: new Date().toISOString() }, { onConflict: "user_id" })
      .then(({ error }: { error: { code?: string } | null }) => { if (error) console.error("[bible] translation not remembered", error.code); });
  };

  // ── Highlight ─────────────────────────────────────────────
  const toggleHighlight = async (verse: BibleVerse, color: string) => {
    const vId = verse.id;
    const existing = highlights[vId];
    if (existing === color) {
      const next = { ...highlights };
      delete next[vId];
      setHighlights(next);
      await db.schema("bible").from("highlights").delete()
        .eq("user_id", userId).eq("bible_id", bibleId).eq("verse_id", vId);
    } else {
      setHighlights({ ...highlights, [vId]: color });
      await db.schema("bible").from("highlights").upsert({
        user_id: userId, bible_id: bibleId,
        reference: verse.reference, verse_id: vId, color,
      }, { onConflict: "user_id,bible_id,verse_id" });
    }
    setSelectedVerse(null);
  };

  // ── Bookmark ──────────────────────────────────────────────
  const toggleBookmark = async () => {
    if (bookmarked) {
      setBookmarked(false);
      await db.schema("bible").from("bookmarks").delete()
        .eq("user_id", userId).eq("bible_id", bibleId)
        .eq("book_id", book.id).eq("chapter_num", chapterNum);
    } else {
      setBookmarked(true);
      await db.schema("bible").from("bookmarks").upsert({
        user_id: userId, bible_id: bibleId,
        reference: `${book.name} ${chapterNum}`,
        book_id: book.id, chapter_num: chapterNum,
      }, { onConflict: "user_id,bible_id,reference" });
    }
  };

  // ── Save note ─────────────────────────────────────────────
  const saveNote = async () => {
    if (!selectedVerse || !noteText.trim()) return;
    setSavingNote(true);
    await db.schema("bible").from("notes").insert({
      user_id: userId, bible_id: bibleId,
      book_id: book.id, chapter_num: chapterNum,
      verse_start: selectedVerse.number, verse_end: selectedVerse.number,
      reference: selectedVerse.reference,
      content: noteText.trim(),
    });
    setNotes({ ...notes, [selectedVerse.number]: noteText.trim() });
    setNoteText("");
    setSavingNote(false);
    setSelectedVerse(null);
  };

  // ── Shared chrome styles ──────────────────────────────────
  const iconBtn: React.CSSProperties = {
    display: "flex", alignItems: "center", justifyContent: "center",
    width: 38, height: 38, borderRadius: 10, fontSize: 18,
    background: "var(--ios-fill)", border: "none", color: "var(--ios-label)",
    cursor: "pointer", flexShrink: 0,
  };
  const pillBtn: React.CSSProperties = {
    display: "flex", alignItems: "center", gap: 6,
    padding: "0 14px", height: 38, borderRadius: 999, border: "none",
    background: "var(--ios-tint)", color: "var(--ios-on-tint)",
    fontSize: 15, fontWeight: 600, cursor: "pointer",
  };

  return (
    <div style={{ maxWidth: "var(--reader-width)", margin: "0 auto", padding: "24px 16px 120px" }}>

      {/* ── Header ── */}
      <div className="under-back" style={{ marginBottom: 24 }}>
        <div className="ios-caption" style={{
          color: "var(--ios-label-2)", fontWeight: 600,
          textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 4,
        }}>
          {book.testament === "OT" ? "Old Testament" : "New Testament"}
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <h1 className="ios-large-title" style={{ margin: 0, color: "var(--ios-label)" }}>
            {book.name} {chapterNum}
          </h1>

          {/* Controls */}
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {/* Version */}
            <select
              value={bibleId}
              onChange={(e) => chooseVersion(e.target.value)}
              aria-label="Bible version"
              style={{
                height: 38, padding: "0 12px", borderRadius: 10, border: "none",
                background: "var(--ios-fill)", fontSize: 15, fontWeight: 600, fontFamily: "inherit",
                color: "var(--ios-label)", cursor: "pointer",
              }}
            >
              {allVersions.map((v) => (
                <option key={v.id} value={v.id}>{v.abbreviation}</option>
              ))}
            </select>

            {/* Bookmark */}
            <button onClick={toggleBookmark}
              title={bookmarked ? "Remove bookmark" : "Bookmark"}
              aria-label={bookmarked ? "Remove bookmark" : "Bookmark"}
              style={{
                ...iconBtn,
                background: bookmarked ? "var(--ios-tint)" : "var(--ios-fill)",
                color: bookmarked ? "var(--ios-on-tint)" : "var(--ios-label)",
              }}>
              <BookmarkIcon />
            </button>

            {/* Read aloud from start — only when the chapter actually loaded,
                so there's no dead control under the "Unable to load" panel. */}
            {chapterData && chapterData.verses.length > 0 && (
              !speaking ? (
                <>
                  <button onClick={() => speakFrom(startIdx)} style={pillBtn}>
                    <PlayIcon style={{ fontSize: 14 }} /> {startIdx > 0 ? `Read from verse ${startVerse}` : "Read aloud"}
                  </button>
                  {startIdx > 0 && <button type="button" className="text-btn" onClick={() => speakFrom(0)}>From the start</button>}
                </>
              ) : (
                <div style={{ display: "flex", gap: 6 }}>
                  <button onClick={pauseResume} style={pillBtn}>
                    {paused ? <><PlayIcon style={{ fontSize: 14 }} /> Resume</> : <><PauseIcon style={{ fontSize: 16 }} /> Pause</>}
                  </button>
                  <button onClick={stopSpeaking} title="Stop"
                    aria-label="Stop reading"
                    style={{ ...iconBtn, color: "var(--ios-red)" }}>
                    <StopIcon />
                  </button>
                </div>
              )
            )}
          </div>
        </div>
      </div>

      {/* ── TTS Settings Bar ── (only when the chapter loaded) */}
      {chapterData && chapterData.verses.length > 0 && (
      <div style={{
        display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap",
        padding: "10px 14px", borderRadius: 12,
        background: "var(--ios-fill)",
        marginBottom: 22,
      }}>
        {/* Speed */}
        <span className="ios-footnote" style={{ color: "var(--ios-label-2)" }}>AI narration · MAI voice</span>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="ios-footnote" style={{ color: "var(--ios-label-2)", fontWeight: 600 }}>Speed</span>
          <input
            type="range" min={0.5} max={2} step={0.05}
            value={speechRate}
            onChange={(e) => setSpeechRate(parseFloat(e.target.value))}
            aria-label="Reading speed"
            style={{ width: 90, accentColor: "var(--ios-tint)" }}
          />
          <span className="ios-footnote ios-num" style={{ color: "var(--ios-label-2)", minWidth: 34 }}>{speechRate.toFixed(2)}×</span>
        </div>

        <span className="ios-footnote" style={{ fontWeight: 600 }} aria-live="polite" aria-atomic="true">
          {book.name} {chapterNum}{readingVerseIdx !== null && chapterData.verses[readingVerseIdx] ? `:${chapterData.verses[readingVerseIdx].number}` : ""}
        </span>
        {/* Reading indicator */}
        {speaking && (
          <div className="ios-footnote" style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--ios-tint)", fontWeight: 600 }}>
            <Icons.SparkleIcon style={{ fontSize: 15, animation: "pulse 1s infinite" }} />
            {advancing ? "Loading next chapter…" : audio.loading ? "Preparing voice…" : paused ? "Paused" : "Reading with MAI voice…"}
          </div>
        )}
      </div>
      )}

      {audio.notice && <p role="status" className="ios-footnote">{audio.notice}</p>}
      {(audio.error || continuationError) && (
        <p role="alert" className="ios-footnote" style={{ color: "var(--ios-red)", marginBottom: 16 }}>
          {audio.error || continuationError} <button onClick={() => speakFrom(readingVerseIdx ?? 0)} className="ios-btn--plain">Try again</button>
        </p>
      )}
      {/* ── Chapter navigation ── */}
      <div className="ios-footnote" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 24 }}>
        {prevChapter
          ? <Link href={`/bible/read/${book.id}/${prevChapter}?v=${bibleId}`} style={{ display: "flex", alignItems: "center", gap: 3, color: "var(--ios-tint)", textDecoration: "none", fontWeight: 500 }}><Icons.ChevronLeft style={{ fontSize: 14 }} />Ch. {prevChapter}</Link>
          : <span />}
        <Link href="/bible/read" style={{ color: "var(--ios-label-2)", textDecoration: "none" }}>All books</Link>
        {nextChapter
          ? <Link href={`/bible/read/${book.id}/${nextChapter}?v=${bibleId}`} style={{ display: "flex", alignItems: "center", gap: 3, color: "var(--ios-tint)", textDecoration: "none", fontWeight: 500 }}>Ch. {nextChapter}<Icons.ChevronRight style={{ fontSize: 14 }} /></Link>
          : <span />}
      </div>

      {/* ── Error state ── */}
      {!chapterData && (
        <div style={{ textAlign: "center", padding: "60px 20px", color: "var(--ios-label-2)" }}>
          <div style={{
            width: 56, height: 56, borderRadius: "50%", margin: "0 auto 14px",
            background: "var(--ios-fill)", display: "flex", alignItems: "center", justifyContent: "center",
            color: "var(--ios-orange)",
          }}>
            <svg viewBox="0 0 24 24" width={28} height={28} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M12 3.5 22 20H2L12 3.5Z" /><path d="M12 10v4M12 17h.01" />
            </svg>
          </div>
          <div className="ios-headline" style={{ color: "var(--ios-label)" }}>Unable to load this chapter</div>
          <div className="ios-footnote" style={{ marginTop: 4 }}>Check your connection, then try again.</div>
        </div>
      )}

      {fellBack && version?.abbreviation !== "KJV" && (
        <p className="ios-subhead" role="status" style={{ margin: "0 0 12px", color: "var(--ios-label-2)" }}>
          {version?.abbreviation ?? "That translation"} isn’t available right now, so this is the King James Version.
        </p>
      )}

      {/* ── Verse text — one verse per row ── */}
      {chapterData && (
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {chapterData.verses.map((verse, idx) => {
            const hlColor  = highlights[verse.id];
            const hlDef    = HIGHLIGHT_COLORS.find((c) => c.key === hlColor);
            const hasNote  = notes[verse.number];
            const isReading = readingVerseIdx === idx;
            const isSelected = selectedVerse?.id === verse.id;

            return (
              <div
                key={verse.id}
                id={`v${verse.number}`}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 14,
                  padding: "10px 12px",
                  borderRadius: 12,
                  background: isReading
                    ? "color-mix(in srgb, var(--ios-tint) 12%, transparent)"
                    : isSelected
                    ? "var(--ios-fill)"
                    : startVerse === verse.number && !speaking && !hlDef
                    ? "color-mix(in srgb, var(--ios-bible) 18%, transparent)"
                    : hlDef
                    ? hlDef.bg
                    : "transparent",
                  border: isSelected
                    ? "1px solid var(--ios-tint)"
                    : "1px solid transparent",
                  cursor: "pointer",
                  transition: "background 120ms",
                }}
                onClick={() => { setSelectedVerse(isSelected ? null : verse); if (!speaking) setStartVerse(verse.number); }}
              >
                {/* Left: verse number, then play */}
                <div style={{
                  display: "flex", flexDirection: "column", alignItems: "center",
                  gap: 4, flexShrink: 0, paddingTop: 2, minWidth: 24,
                }}>
                  <span className="ios-num" style={{ fontSize: 14, fontWeight: 600, color: "var(--ios-label-2)", lineHeight: "28px" }}>{verse.number}</span>
                  <button
                    onClick={(e) => { e.stopPropagation(); speakFrom(idx); }}
                    title={`Read from verse ${verse.number}`}
                    aria-label={`Read from verse ${verse.number}`}
                    style={{
                      background: isReading ? "var(--ios-tint)" : "transparent",
                      border: "none", cursor: "pointer", minWidth: 40, minHeight: 36,
                      borderRadius: 10, fontSize: 13,
                      color: isReading ? "var(--ios-on-tint)" : "var(--ios-label-2)",
                      opacity: 1,
                      transition: "opacity 120ms",
                      display: "flex", alignItems: "center", justifyContent: "center",
                    }}
                  >
                    <PlayIcon />
                  </button>
                </div>

                {/* Right: verse text */}
                <div style={{
                  fontSize: 18,
                  lineHeight: 1.75,
                  color: "var(--ios-label)",
                  flex: 1,
                }}>
                  {verse.text}
                  {hasNote && (
                    <span
                      title="You have a note here"
                      style={{ display: "inline-flex", verticalAlign: "middle", fontSize: 13, color: "var(--ios-tint)", marginLeft: 6, cursor: "pointer" }}
                      onClick={(e) => { e.stopPropagation(); setSelectedVerse(verse); }}
                    ><Icons.ComposeIcon /></span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Bottom chapter nav ── */}
      {chapterData && (
        <div className="ios-footnote" style={{ display: "flex", justifyContent: "space-between", marginTop: 44, paddingTop: 20, borderTop: "1px solid var(--ios-separator)" }}>
          {prevChapter
            ? <Link href={`/bible/read/${book.id}/${prevChapter}?v=${bibleId}`} style={{
                display: "flex", alignItems: "center", gap: 4,
                color: "var(--ios-tint)", textDecoration: "none", fontWeight: 500,
              }}><Icons.ChevronLeft style={{ fontSize: 15 }} />{book.name} {prevChapter}</Link>
            : <span />}
          {nextChapter
            ? <Link href={`/bible/read/${book.id}/${nextChapter}?v=${bibleId}`} style={{
                display: "flex", alignItems: "center", gap: 4,
                color: "var(--ios-tint)", textDecoration: "none", fontWeight: 500,
              }}>{book.name} {nextChapter}<Icons.ChevronRight style={{ fontSize: 15 }} /></Link>
            : <span />}
        </div>
      )}

      {/* ── Verse action sheet ── */}
      {selectedVerse && (
        <>
          <div className="ios-sheet-backdrop" onClick={() => setSelectedVerse(null)} aria-hidden="true" />
          <div className="ios-sheet" role="dialog" aria-modal="true" aria-label={`Verse ${selectedVerse.reference}`}>
            <div className="ios-grabber" />

            {/* Header */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
              <span style={{ width: 60 }} />
              <span className="ios-headline">{selectedVerse.reference}</span>
              <button className="ios-btn--plain" style={{ width: 60, textAlign: "right" }} onClick={() => setSelectedVerse(null)}>Done</button>
            </div>

            {/* Verse preview */}
            <div style={{
              fontSize: 16, color: "var(--ios-label-2)", margin: "4px 0 14px",
              lineHeight: 1.6,
              borderLeft: "3px solid var(--ios-tint)", paddingLeft: 12,
            }}>
              {selectedVerse.text}
            </div>

            {/* Read from here */}
            <button
              onClick={() => {
                const idx = chapterData?.verses.findIndex((v) => v.id === selectedVerse.id) ?? 0;
                speakFrom(idx);
                setSelectedVerse(null);
              }}
              style={{
                display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                width: "100%", padding: "12px", borderRadius: 12, border: "none",
                background: "var(--ios-fill)", color: "var(--ios-tint)",
                fontSize: 16, fontWeight: 600, cursor: "pointer", marginBottom: 18,
              }}
            >
              <PlayIcon style={{ fontSize: 14 }} /> Read from here in {fellBack ? "KJV" : version.abbreviation}
            </button>

            {/* Highlight colors */}
            <div className="ios-group-header" style={{ padding: "0 0 8px" }}>Highlight</div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
              {HIGHLIGHT_COLORS.map((c) => (
                <button
                  key={c.key}
                  onClick={() => toggleHighlight(selectedVerse, c.key)}
                  title={c.label}
                  aria-label={c.label}
                  style={{
                    width: 34, height: 34, borderRadius: "50%",
                    background: c.bg,
                    border: highlights[selectedVerse.id] === c.key
                      ? `2px solid ${c.dot}` : "2px solid transparent",
                    cursor: "pointer", position: "relative",
                  }}
                >
                  {highlights[selectedVerse.id] === c.key && (
                    <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: c.dot }}>
                      <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12.5l4 4L19 7" /></svg>
                    </span>
                  )}
                </button>
              ))}
              {highlights[selectedVerse.id] && (
                <button
                  onClick={() => toggleHighlight(selectedVerse, highlights[selectedVerse.id])}
                  className="ios-footnote"
                  style={{ color: "var(--ios-label-2)", background: "none", border: "none", cursor: "pointer", marginLeft: "auto" }}
                >
                  Clear
                </button>
              )}
            </div>

            {/* Note */}
            <div className="ios-group-header" style={{ padding: "0 0 8px" }}>Note</div>
            <textarea
              placeholder={notes[selectedVerse.number] ? "Edit note…" : "Add a note…"}
              defaultValue={notes[selectedVerse.number] ?? ""}
              onChange={(e) => setNoteText(e.target.value)}
              rows={3}
              style={{
                width: "100%", padding: "12px 14px",
                border: "none", borderRadius: 12,
                fontSize: 16, fontFamily: "inherit", resize: "none",
                boxSizing: "border-box", background: "var(--ios-fill)",
                color: "var(--ios-label)", lineHeight: 1.5, marginBottom: 12,
              }}
            />

            {noteText.trim() && (
              <button onClick={saveNote} disabled={savingNote} className="ios-btn ios-btn--primary">
                {savingNote ? "Saving…" : "Save note"}
              </button>
            )}
          </div>
        </>
      )}

    </div>
  );
}
