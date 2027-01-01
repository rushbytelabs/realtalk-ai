import { baseUrl } from "@/lib/server/providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const groq = process.env.GROQ_API_KEY;
  const openai = process.env.OPENAI_API_KEY;
  if (!groq && !openai) return Response.json({ error: "No transcription provider configured" }, { status: 503 });

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || !file.size || file.size > 15_000_000) {
    return Response.json({ error: "Invalid audio" }, { status: 400 });
  }
  const out = new FormData();
  out.set("file", file, file.type.includes("mp4") ? "speech.mp4" : "speech.webm");
  out.set("model", groq ? "whisper-large-v3-turbo" : "gpt-4o-mini-transcribe");
  const lang = String(form?.get("language") ?? "").slice(0, 2);
  if (/^[a-z]{2}$/.test(lang)) out.set("language", lang);

  const res = await fetch(
    `${baseUrl(groq ? "groq" : "openai")}/audio/transcriptions`,
    { method: "POST", headers: { authorization: `Bearer ${groq || openai}` }, body: out, signal: AbortSignal.timeout(30000) },
  ).catch(() => null);
  if (!res?.ok) return Response.json({ error: "Transcription failed" }, { status: 502 });
  const data = await res.json();
  return Response.json({ text: String(data.text ?? "").trim() });
}
