// The words of a passage, from the files in public/bible/kjv. Browser only.
import { type Passage } from "./scripture";

interface BookFile { t: string[][]; p: number[][]; x: Record<string, string[]> }
const cache = new Map<number, Promise<BookFile>>();

export function loadBook(b: number): Promise<BookFile> {
  let hit = cache.get(b);
  if (!hit) {
    hit = fetch(`/bible/kjv/${b}.json`).then((r) => {
      if (!r.ok) throw new Error("Could not load this book.");
      return r.json() as Promise<BookFile>;
    });
    // A failed download must not be remembered, or one dropped signal in a
    // church building would lock the book out until the page is reloaded.
    hit.catch(() => cache.delete(b));
    cache.set(b, hit);
  }
  return hit;
}

export async function passageText(p: Passage): Promise<string> {
  const verses = (await loadBook(p.b)).t[p.c - 1];
  return p.v ? verses.slice(p.v - 1, p.e || p.v).join(" ") : `${verses.slice(0, 3).join(" ")} …`;
}

export async function related(p: Passage): Promise<Passage[]> {
  const list = (await loadBook(p.b)).x[`${p.c}.${p.v || 1}`] ?? [];
  return list.map((k) => {
    const [b, c, v] = k.split(".");
    const [from, to] = v.split("-");
    return { b: Number(b), c: Number(c), v: Number(from), e: Number(to ?? 0) };
  });
}

/** Verses holding every word, the exact phrase first. */
export async function searchWords(query: string, limit = 6, onProgress?: (done: number) => void): Promise<{ total: number; hits: Passage[] }> {
  const words = query.toLowerCase().match(/[a-z]+/g) ?? [];
  if (!words.length) return { total: 0, hits: [] };
  const books: BookFile[] = [];
  const todo = Array.from({ length: 66 }, (_, i) => i);
  let done = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let b = todo.shift(); b !== undefined; b = todo.shift()) { books[b] = await loadBook(b); onProgress?.(++done); }
  }));
  const phrase = new RegExp(`\\b${words.join("[^a-z]+")}`, "i");
  const each = words.map((w) => new RegExp(`\\b${w}`, "i"));
  const first: Passage[] = [], rest: Passage[] = [];
  books.forEach((f, b) => f.t.forEach((ch, c) => ch.forEach((t, v) => {
    const p = { b, c: c + 1, v: v + 1, e: 0 };
    if (phrase.test(t)) first.push(p);
    else if (each.every((r) => r.test(t))) rest.push(p);
  })));
  const all = [...first, ...rest];
  return { total: all.length, hits: all.slice(0, limit) };
}
