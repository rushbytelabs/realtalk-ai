import { TTS_PROVIDERS } from "@/lib/server/tts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  const text = typeof b?.text === "string" ? b.text.trim() : "";
  if (!text || text.length > 1200) return Response.json({ error: "Invalid text" }, { status: 400 });
  const provider = Object.hasOwn(TTS_PROVIDERS, b.provider) ? (b.provider as keyof typeof TTS_PROVIDERS) : "edge";
  const clamp = (n: unknown) => Math.max(-50, Math.min(50, Math.round(Number(n) || 0)));
  const request = { text, voice: String(b.voice ?? ""), rate: clamp(b.rate), pitch: clamp(b.pitch), style: b.style !== false };

  // Attempt 1: requested voice. Attempt 2: a dependable fallback voice. Attempt 3: plain text,
  // in case the SSML styling itself was rejected by the service for this sentence.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fallback = /Andrew|Brian|Guy|Ryan/.test(request.voice) ? "en-US-BrianNeural" : "en-US-AvaMultilingualNeural";
      const voice = attempt && provider === "edge" ? fallback : request.voice;
      const style = attempt >= 2 ? false : request.style;
      const { audio, words } = await TTS_PROVIDERS[provider]({ ...request, voice, style });
      return Response.json({ audio: audio.toString("base64"), words });
    } catch (err) {
      console.error("TTS failed", provider, attempt, err instanceof Error ? err.message : err);
    }
  }
  return Response.json({ error: "Speech synthesis failed" }, { status: 502 });
}
