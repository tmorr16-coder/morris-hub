import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/supabase/server";
import { openrouterConfigured } from "@/lib/openrouter";
import { audioFormat, transcribe } from "@/lib/transcribe";
import { recordFailure, clearFailures } from "@/lib/system-events";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BYTES = 4 * 1024 * 1024; // Vercel refuses a body over 4.5 MB
const recent = new Map<string, number[]>();

/** A recording in, its words out. The audio is not kept. */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!openrouterConfigured()) return NextResponse.json({ error: "Voice isn’t set up yet. You can type instead." }, { status: 503 });

  const format = audioFormat(req.headers.get("content-type") ?? "");
  if (!format) return NextResponse.json({ error: "This device records in a format we can’t read. You can type instead." }, { status: 415 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return NextResponse.json({ error: "That recording is too long. Try a shorter one." }, { status: 413 });

  const now = Date.now();
  for (const [id, times] of recent) if (times.at(-1)! < now - 600_000) recent.delete(id);
  const times = (recent.get(user.id) ?? []).filter((t) => t > now - 600_000);
  if (times.length >= 30) return NextResponse.json({ error: "That’s a lot of recordings. Wait a few minutes and try again." }, { status: 429 });
  recent.set(user.id, [...times, now]);

  const audio = Buffer.from(await req.arrayBuffer());
  if (!audio.length) return NextResponse.json({ error: "We didn’t hear anything. Try again." }, { status: 400 });
  if (audio.length > MAX_BYTES) return NextResponse.json({ error: "That recording is too long. Try a shorter one." }, { status: 413 });

  try {
    const text = await transcribe(audio, format);
    await clearFailures("openrouter", "transcribe");
    if (!text) return NextResponse.json({ error: "We didn’t hear any words. Try again, a little closer." }, { status: 422 });
    return NextResponse.json({ text });
  } catch (e) {
    await recordFailure({ source: "openrouter", subject: "transcribe", userId: user.id, message: e instanceof Error ? e.message : "Transcription failed" });
    return NextResponse.json({ error: "We couldn’t turn that into words. Try again, or type it." }, { status: 502 });
  }
}
