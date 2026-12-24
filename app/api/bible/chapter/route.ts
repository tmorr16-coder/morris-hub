import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { BIBLE_BOOKS, DEFAULT_VERSION_ID, KNOWN_VERSIONS, fetchChapter } from "@/lib/bible-api";

// Everything the reader offers. This was four of them, and the rest quietly came
// back as King James when read-aloud moved on to the next chapter.
const ALLOWED_BIBLE_IDS = new Set(KNOWN_VERSIONS.map((v) => v.id));
const ALLOWED_BOOK_IDS = new Set(BIBLE_BOOKS.map((b) => b.id));

export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Unauthorized", { status: 401 });

  const { searchParams } = new URL(req.url);
  const requestedBibleId = searchParams.get("bibleId");
  const bibleId = requestedBibleId ?? DEFAULT_VERSION_ID;
  if (!ALLOWED_BIBLE_IDS.has(bibleId)) return new NextResponse("Unknown translation", { status: 400 });
  const bookId = searchParams.get("bookId");
  const chapter = parseInt(searchParams.get("chapter") ?? "1");

  if (!bookId) return new NextResponse("bookId required", { status: 400 });
  if (!ALLOWED_BOOK_IDS.has(bookId)) {
    return new NextResponse("Invalid bookId", { status: 400 });
  }

  try {
    const data = await fetchChapter(bibleId, bookId, chapter);
    return NextResponse.json(data);
  } catch (e) {
    return new NextResponse(e instanceof Error ? e.message : "Fetch failed", { status: 500 });
  }
}
