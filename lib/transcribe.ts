// Speech to text, through OpenRouter's transcription endpoint and the same
// OPENROUTER_API_KEY as Buddy's voice and the panel.
// https://openrouter.ai/docs/guides/overview/multimodal/stt
//
// The browser has its own speech recognition, but it is unreliable once the app
// has been added to an iPhone's Home Screen. Recording works there, so the app
// records and the words are worked out here.

/** Best first. The second is only asked when the first can't answer. */
const MODELS = [process.env.TRANSCRIBE_MODEL ?? "openai/gpt-4o-transcribe", "openai/whisper-1"];

/** What the endpoint calls the container a browser recorded into, or null when it takes no such thing. */
export function audioFormat(contentType: string): string | null {
  const t = contentType.toLowerCase().split(";")[0].trim();
  const known: Record<string, string> = {
    "audio/webm": "webm", "video/webm": "webm", "audio/mp4": "m4a", "video/mp4": "m4a", "audio/x-m4a": "m4a", "audio/m4a": "m4a",
    "audio/aac": "aac", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav",
  };
  return known[t] ?? null;
}

export async function transcribe(audio: Buffer, format: string): Promise<string> {
  let last = "";
  for (const model of [...new Set(MODELS)]) {
    try {
      const res = await fetch("https://openrouter.ai/api/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, language: "en", input_audio: { data: audio.toString("base64"), format } }),
        signal: AbortSignal.timeout(25_000),
      });
      if (res.ok) {
        const data = await res.json();
        if (typeof data?.text === "string") return data.text.trim();
        last = `${model}: no text in the answer`;
      } else last = `${model}: ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`;
    } catch (e) {
      last = `${model}: ${e instanceof Error ? e.message : "failed"}`;
    }
  }
  throw new Error(last);
}
