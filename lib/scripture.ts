// Reading scripture references the way people type and say them.
//
// "rom 8 28", "1co13:4", "jude 3", "luke 15 11-24, rom 5 8 and ps 23" all have
// to land on the right verse on the first try: a sermon starts with a passage,
// and nobody has time to correct a search box while the preacher is reading.
//
// Pure and client-safe. The text itself is served from public/bible/kjv.

import { VERSE_COUNTS } from "./bible-verses";

/** Book order matches BIBLE_BOOKS in lib/bible-api.ts, index for index. */
export const BOOKS: readonly { id: string; name: string }[] = [
  ["GEN", "Genesis"], ["EXO", "Exodus"], ["LEV", "Leviticus"], ["NUM", "Numbers"], ["DEU", "Deuteronomy"], ["JOS", "Joshua"],
  ["JDG", "Judges"], ["RUT", "Ruth"], ["1SA", "1 Samuel"], ["2SA", "2 Samuel"], ["1KI", "1 Kings"], ["2KI", "2 Kings"],
  ["1CH", "1 Chronicles"], ["2CH", "2 Chronicles"], ["EZR", "Ezra"], ["NEH", "Nehemiah"], ["EST", "Esther"], ["JOB", "Job"],
  ["PSA", "Psalms"], ["PRO", "Proverbs"], ["ECC", "Ecclesiastes"], ["SNG", "Song of Solomon"], ["ISA", "Isaiah"], ["JER", "Jeremiah"],
  ["LAM", "Lamentations"], ["EZK", "Ezekiel"], ["DAN", "Daniel"], ["HOS", "Hosea"], ["JOL", "Joel"], ["AMO", "Amos"], ["OBA", "Obadiah"],
  ["JON", "Jonah"], ["MIC", "Micah"], ["NAM", "Nahum"], ["HAB", "Habakkuk"], ["ZEP", "Zephaniah"], ["HAG", "Haggai"], ["ZEC", "Zechariah"],
  ["MAL", "Malachi"], ["MAT", "Matthew"], ["MRK", "Mark"], ["LUK", "Luke"], ["JHN", "John"], ["ACT", "Acts"], ["ROM", "Romans"],
  ["1CO", "1 Corinthians"], ["2CO", "2 Corinthians"], ["GAL", "Galatians"], ["EPH", "Ephesians"], ["PHP", "Philippians"], ["COL", "Colossians"],
  ["1TH", "1 Thessalonians"], ["2TH", "2 Thessalonians"], ["1TI", "1 Timothy"], ["2TI", "2 Timothy"], ["TIT", "Titus"], ["PHM", "Philemon"],
  ["HEB", "Hebrews"], ["JAS", "James"], ["1PE", "1 Peter"], ["2PE", "2 Peter"], ["1JN", "1 John"], ["2JN", "2 John"], ["3JN", "3 John"],
  ["JUD", "Jude"], ["REV", "Revelation"],
].map(([id, name]) => ({ id, name }));

/** A chapter, a verse, or a run of verses. `v` 0 means the whole chapter; `e` 0 means a single verse. */
export interface Passage { b: number; c: number; v: number; e: number }

const ALIAS: Record<string, number> = {
  ps: 18, psa: 18, pss: 18, jn: 42, jhn: 42, mt: 39, mk: 40, mrk: 40, lk: 41, phil: 49, php: 49, phm: 56, philem: 56, jas: 58, jm: 58,
  gn: 0, ex: 1, lv: 2, nm: 3, dt: 4, jdg: 6, judg: 6, prv: 19, pr: 19, ec: 20, sos: 21, song: 21, is: 22, jer: 23, ez: 25, ezk: 25, dn: 26,
  ob: 30, hb: 34, hg: 36, ac: 43, ro: 44, rm: 44, ga: 47, col: 50, tit: 55, heb: 57, jud: 64, jude: 64, rv: 65, re: 65,
};
const NUMBERED: Record<string, string> = { co: "cor", jn: "john", pt: "pet", pe: "pet", sm: "sam", kgs: "kings", kg: "kings", th: "thess", ti: "tim", chr: "chron" };
const ORDINAL: Record<string, number> = { first: 1, i: 1, second: 2, ii: 2, third: 3, iii: 3 };
const squeeze = (s: string) => s.toLowerCase().replace(/[.\s]/g, "");

/** The book a name or abbreviation means, or -1. */
export function bookIndex(name: string): number {
  let k = squeeze(name).replace(/^(first|iii|ii|i(?=[ckpstj][a-z])|second|third)/, (m) => String(ORDINAL[m]));
  if (k in ALIAS) return ALIAS[k];
  const m = k.match(/^([123])(.*)$/);
  if (m) k = m[1] + (NUMBERED[m[2]] ?? m[2]);
  if (k.replace(/\d/, "").length < 3) return -1;
  return BOOKS.findIndex((b) => squeeze(b.name).startsWith(k));
}

/** Books a half-typed name could still become, best guess first. */
export function bookMatches(text: string, limit = 8): number[] {
  const k = squeeze(text).replace(/^(first|second|third)/, (m) => String(ORDINAL[m]));
  if (!k) return [];
  const names = BOOKS.map((b, i) => [squeeze(b.name), i] as const);
  const exact = bookIndex(text);
  const list = [
    ...(exact >= 0 ? [exact] : []),
    ...names.filter(([n]) => n.startsWith(k)).map(([, i]) => i),
    ...names.filter(([n]) => /^[a-z]/.test(k) && /^\d/.test(n) && n.slice(1).startsWith(k)).map(([, i]) => i),
  ];
  return [...new Set(list)].slice(0, limit);
}

export const chapterCount = (b: number) => VERSE_COUNTS[b]?.length ?? 0;
export const verseCount = (b: number, c: number) => VERSE_COUNTS[b]?.[c - 1] ?? 0;

function valid(p: Passage): Passage | null {
  if (p.b < 0 || p.c < 1 || p.c > chapterCount(p.b)) return null;
  const last = verseCount(p.b, p.c);
  if (p.v && p.v > last) return null;
  return { ...p, e: p.e > p.v ? Math.min(p.e, last) : 0 };
}

/** "jude 3" is a verse, not a chapter, and "rom828" is chapter 8, verse 28. */
function untangle(p: Passage): Passage {
  if (p.b < 0 || p.v) return p;
  if (chapterCount(p.b) === 1 && p.c > 1) return { ...p, c: 1, v: p.c };
  if (p.c <= chapterCount(p.b)) return p;
  const d = String(p.c);
  for (let i = d.length - 1; i > 0; i--) {
    const c = Number(d.slice(0, i)), v = Number(d.slice(i));
    if (d[i] !== "0" && valid({ b: p.b, c, v, e: 0 })) return { ...p, c, v };
  }
  return p;
}

const ONE = /^((?:[1-3]|I{1,3}|First|Second|Third)\s*)?([A-Za-z]{2,}(?:\s+of\s+[A-Za-z]+)?)\.?\s*(\d{1,3})(?:\s*[:.]\s*(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?|\s+(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?)?$/i;

/** One reference, or null when it isn't one or doesn't exist. */
export function parsePassage(text: string): Passage | null {
  const s = text.trim();
  const m = s.match(ONE);
  if (m) return valid(untangle({ b: bookIndex((m[1] ?? "") + m[2]), c: Number(m[3]), v: Number(m[4] ?? m[6] ?? 0), e: Number(m[5] ?? m[7] ?? 0) }));
  const b = BOOKS.findIndex((x) => x.name.toLowerCase() === s.toLowerCase());
  return b >= 0 ? { b, c: 1, v: 0, e: 0 } : null;
}

const SEPARATOR = /\s*(?:[,;&\n+]|\band\b)\s*/i;

/**
 * Several references at once. A part without a book carries on from the one
 * before it: "rom 8 28, 31; 12 1" is Romans 8:28, 8:31 and 12:1.
 */
export function parsePassages(text: string): { found: Passage[]; unknown: string[] } {
  const found: Passage[] = [], unknown: string[] = [];
  let prev: Passage | null = null;
  const spaced = text.replace(/([a-z]\.?\s*\d[\d\s:.\-–]*?)\s+(?=(?:[1-3]\s*)?[a-z]{2,})/gi, "$1, ");
  for (const part of spaced.split(SEPARATOR)) {
    if (!part.trim()) continue;
    let p = parsePassage(part);
    if (!p && prev && /^[\d\s:.\-–]+$/.test(part)) {
      const m = part.trim().match(/^(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?$/);
      p = m
        ? valid(prev.v ? { b: prev.b, c: prev.c, v: Number(m[1]), e: Number(m[2] ?? 0) } : { b: prev.b, c: Number(m[1]), v: 0, e: 0 })
        : parsePassage(`${BOOKS[prev.b].name} ${part}`);
    }
    if (p) { prev = p; if (!found.some((f) => passageKey(f) === passageKey(p))) found.push(p); }
    else unknown.push(part.trim());
  }
  return { found, unknown };
}

/** What's finished and what's still being typed, for a search box that takes a list. */
export function splitTail(text: string): { head: string; tail: string } {
  const m = text.match(/^([\s\S]*(?:[,;&\n+]|\band\b)\s*)([\s\S]*)$/i);
  if (!m) return { head: "", tail: text };
  const { found, unknown } = parsePassages(m[1]);
  return found.length && !unknown.length ? { head: m[1], tail: m[2] } : { head: "", tail: text };
}

export function passageLabel(p: Passage): string {
  const name = BOOKS[p.b].name === "Psalms" ? "Psalm" : BOOKS[p.b].name;
  return `${name} ${p.c}${p.v ? `:${p.v}${p.e ? `-${p.e}` : ""}` : ""}`;
}

/** Stored form: "ROM.8.28", "LUK.15.11-24", "PSA.23". */
export function passageKey(p: Passage): string {
  return `${BOOKS[p.b].id}.${p.c}${p.v ? `.${p.v}${p.e ? `-${p.e}` : ""}` : ""}`;
}
export function fromKey(key: string): Passage | null {
  const m = key.match(/^([0-9A-Z]{3})\.(\d{1,3})(?:\.(\d{1,3})(?:-(\d{1,3}))?)?$/);
  return m ? valid({ b: BOOKS.findIndex((x) => x.id === m[1]), c: Number(m[2]), v: Number(m[3] ?? 0), e: Number(m[4] ?? 0) }) : null;
}
export const passageHref = (p: Passage) => `/bible/read/${BOOKS[p.b].id}/${p.c}${p.v ? `#v${p.v}` : ""}`;

export interface TextPart { text: string; passage?: Passage }

/**
 * Finds references inside a sentence, for turning notes into links. Stricter
 * than the search box: "room 12" and "Mark 4 of us" must stay plain words, so it
 * wants chapter:verse or a full book name.
 */
export function linkPassages(text: string): TextPart[] {
  const out: TextPart[] = [];
  const g = /((?:\b[1-3]|\bI{1,3})\s*)?\b([A-Za-z]{2,}(?: of [A-Za-z]+)?)\.?\s*(\d{1,3})(?::(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?)?/g;
  let from = 0;
  const push = (start: number, end: number, passage: Passage) => {
    if (start > from) out.push({ text: text.slice(from, start) });
    out.push({ text: text.slice(start, end), passage });
    from = end;
  };
  for (let m = g.exec(text); m; m = g.exec(text)) {
    let b = bookIndex((m[1] ?? "") + m[2]), start = m.index;
    if (b < 0 && m[1]) { b = bookIndex(m[2]); start += m[1].length; }
    if (b < 0) continue;
    const spelled = /^[A-Z]/.test(m[2]) && (BOOKS[b].name.endsWith(m[2]) || m[2] === "Psalm") && !/^(Mark|Job|Acts|Numbers)$/.test(m[2]);
    if (!m[4] && !spelled) continue;
    const p = valid({ b, c: Number(m[3]), v: Number(m[4] ?? 0), e: Number(m[5] ?? 0) });
    if (!p) continue;
    let end = m.index + m[0].length;
    push(start, end, p);
    // "Romans 8:28; 12:1", but not "Romans 8:28; 7:30 PM"
    for (let more = p.v ? next(text.slice(end)) : null; more; more = next(text.slice(end))) {
      const q = valid({ b, c: Number(more[2]), v: Number(more[3]), e: Number(more[4] ?? 0) });
      if (!q) break;
      push(end + more[1].length, end + more[0].length, q);
      end += more[0].length;
    }
    g.lastIndex = end;
  }
  if (from < text.length) out.push({ text: text.slice(from) });
  return out;
}
const next = (rest: string) => /^(\s*[,;]\s*(?:and\s+)?)(\d{1,3}):(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?(?!\d|\s*[ap]\.?m)/i.exec(rest);

/** Do two passages share a verse? A whole chapter covers every verse in it. */
export function overlaps(a: Passage, b: Passage): boolean {
  if (a.b !== b.b || a.c !== b.c) return false;
  if (!a.v || !b.v) return true;
  return a.v <= (b.e || b.v) && b.v <= (a.e || a.v);
}
