import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import type { WordTiming } from "@/lib/types";

export interface Speech {
  audio: Buffer;
  words: WordTiming[];
}

interface TtsRequest {
  text: string;
  voice: string;
  /** percentage offsets, -50..50 */
  rate: number;
  pitch: number;
  /** Emphasise shouted words and stretch ellipses in the voice itself (Edge SSML). */
  style?: boolean;
}

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ");

const signed = (n: number) => `${n >= 0 ? "+" : ""}${n}%`;

/**
 * Escaped text with SSML stress on ALL-CAPS words and dramatic pauses on ellipses.
 * Everything the user/model wrote is XML-escaped before any tag is added, so the only
 * markup in the request is the markup built here.
 */
function styledText(text: string): string {
  return text
    .split(/(\s+)/)
    .map((token) => {
      if (!token || /^\s+$/.test(token)) return escapeXml(token);
      const safe = escapeXml(token);
      // ALL-CAPS word of 2+ letters (allows punctuation around it and DON'T-style contractions)
      const letters = token.replace(/[^A-Za-z]/g, "");
      if (letters.length >= 2 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) {
        return safe.replace(/([A-Z]{2,}(?:['’][A-Z]+)?[A-Z]?)/, '<emphasis level="strong">$1</emphasis>');
      }
      return safe;
    })
    .join("")
    .replace(/(?:\.\.\.|…)+/g, '<break time="380ms"/>');
}

async function edge({ text, voice, rate, pitch, style }: TtsRequest): Promise<Speech> {
  if (!/^[a-z]{2,3}-[A-Za-z]{2,4}-\w+Neural$/.test(voice)) throw new Error("Invalid voice");
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 6000, synthesisTimeoutMs: 15000 });
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, { wordBoundaryEnabled: true });
    const body = style ? styledText(text) : escapeXml(text);
    const { audioStream, metadataStream } = tts.toStream(body, {
      rate: signed(rate),
      pitch: signed(pitch),
    });
    const chunks: Buffer[] = [];
    const words: WordTiming[] = [];
    metadataStream?.on("data", (d: Buffer) => {
      try {
        for (const m of JSON.parse(d.toString()).Metadata ?? []) {
          if (m.Type !== "WordBoundary") continue;
          const start = m.Data.Offset / 1e7;
          words.push({ text: m.Data.text.Text, start, end: start + m.Data.Duration / 1e7 });
        }
      } catch {
        /* partial metadata frame */
      }
    });
    await new Promise<void>((resolve, reject) => {
      audioStream.on("data", (d: Buffer) => chunks.push(d));
      audioStream.on("end", resolve);
      audioStream.on("error", reject);
    });
    const audio = Buffer.concat(chunks);
    if (!audio.length) throw new Error("Empty audio");
    return { audio, words };
  } finally {
    tts.close();
  }
}

async function openai({ text, voice, rate, style }: TtsRequest): Promise<Speech> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("OPENAI_API_KEY is not set");
  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: process.env.OPENAI_TTS_MODEL || "gpt-4o-mini-tts",
      voice,
      input: text.replace(/(?:\.\.\.|…)+/g, ", "),
      speed: 1 + rate / 100,
      response_format: "mp3",
      ...(style
        ? { instructions: "Speak like a blunt, sharp-witted woman talking to a friend: dry, expressive, slightly menacing, with real emphasis on the stressed words. Never flat or robotic." }
        : {}),
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`OpenAI TTS ${res.status}`);
  return { audio: Buffer.from(await res.arrayBuffer()), words: [] };
}

async function elevenlabs({ text, voice }: TtsRequest): Promise<Speech> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error("ELEVENLABS_API_KEY is not set");
  const id = /^[A-Za-z0-9]{10,40}$/.test(voice) ? voice : process.env.ELEVENLABS_VOICE_ID || "EXAVITQu4vr4xnSDxMaL";
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${id}/with-timestamps`, {
    method: "POST",
    headers: { "content-type": "application/json", "xi-api-key": key },
    body: JSON.stringify({ text, model_id: "eleven_flash_v2_5" }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}`);
  const data = await res.json();
  const a = data.alignment;
  const words: WordTiming[] = [];
  let word: WordTiming | null = null;
  a?.characters?.forEach((c: string, i: number) => {
    if (/\s/.test(c)) {
      word = null;
      return;
    }
    if (!word) {
      word = { text: "", start: a.character_start_times_seconds[i], end: 0 };
      words.push(word);
    }
    word.text += c;
    word.end = a.character_end_times_seconds[i];
  });
  return { audio: Buffer.from(data.audio_base64, "base64"), words };
}

/** Add further vendors here. */
export const TTS_PROVIDERS = { edge, openai, elevenlabs };
