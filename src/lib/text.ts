import type { Mood } from "./types";

const MOODS: Mood[] = ["neutral", "happy", "sad", "surprised", "thoughtful", "concerned", "excited"];

/**
 * Turns raw model output into the canonical response text: the exact string that is
 * both displayed and spoken. Also extracts the leading mood tag.
 */
export function canonicalize(raw: string): { text: string; mood: Mood | null } {
  let body = raw.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").replace(/^\s+/, "");
  let mood: Mood | null = null;

  // Hold back a partially streamed tag.
  if (/^\[[a-z]{0,14}$/i.test(body) || /^<(t(h(i(nk?)?)?)?)?$/i.test(body)) return { text: "", mood };

  const tag = body.match(/^\[([a-z]+)\]\s*/i);
  if (tag) {
    const m = tag[1].toLowerCase() as Mood;
    mood = MOODS.includes(m) ? m : "neutral";
    body = body.slice(tag[0].length);
  }

  const text = body
    .replace(/\[(neutral|happy|sad|surprised|thoughtful|concerned|excited)\]\s*/gi, "")
    .replace(/```[a-z]*\n?/gi, "")
    .replace(/\[([^\]]+)\]\((?:[^)]*)\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-•*]\s+/gm, "")
    .replace(/[*`]|__/g, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n");

  return { text, mood };
}

export interface Chunk {
  text: string;
  /** character offset of this chunk in the canonical text */
  offset: number;
}

/**
 * Splits a growing string into speakable sentence chunks. The first chunk is emitted
 * as early as possible to keep latency low; later ones are a bit longer for prosody.
 */
export class SentenceChunker {
  private consumed = 0;
  private count = 0;

  push(full: string, final = false): Chunk[] {
    const out: Chunk[] = [];
    for (;;) {
      const rest = full.slice(this.consumed);
      if (!rest.trim()) break;
      const min = this.count === 0 ? 2 : 45;
      let cut = -1;
      const re = /(?:[.!?…]+["'”’)\]]*(?=\s)|[。！？]|\n)/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(rest))) {
        const end = m.index + m[0].length;
        // Don't split on common abbreviations.
        if (/\b(mr|mrs|ms|dr|prof|e\.g|i\.e|vs|st)\.$/i.test(rest.slice(0, end))) continue;
        if (/(^|\n)\s*\d{1,2}\.$/.test(rest.slice(0, end))) continue;
        if (end >= min) {
          cut = end;
          break;
        }
      }
      if (cut < 0 && rest.length > 220) {
        const soft = Math.max(rest.lastIndexOf(", ", 220), rest.lastIndexOf("; ", 220));
        cut = soft > 60 ? soft + 1 : rest.lastIndexOf(" ", 220) + 1 || 220;
      }
      if (cut < 0) {
        if (!final) break;
        cut = rest.length;
      }
      const piece = rest.slice(0, cut);
      const lead = piece.length - piece.trimStart().length;
      if (/[\p{L}\p{N}]/u.test(piece)) {
        out.push({ text: piece.trim(), offset: this.consumed + lead });
        this.count++;
      }
      this.consumed += cut;
    }
    return out;
  }
}
