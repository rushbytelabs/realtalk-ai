import type { WordTiming } from "@/lib/types";

/** Oculus / OVR viseme set, matching the avatar's `viseme_*` blendshapes. */
export type Viseme = "sil" | "PP" | "FF" | "TH" | "DD" | "kk" | "CH" | "SS" | "nn" | "RR" | "aa" | "E" | "I" | "O" | "U";

export interface VisemeEvent {
  v: Viseme;
  start: number;
  end: number;
}

const DIGRAPHS: Record<string, Viseme[]> = {
  tion: ["CH", "E", "nn"],
  sion: ["CH", "nn"],
  eigh: ["E", "I"],
  augh: ["O"],
  igh: ["aa", "I"],
  dge: ["CH"],
  tch: ["CH"],
  air: ["E", "RR"],
  ear: ["I", "RR"],
  eer: ["I", "RR"],
  oor: ["O", "RR"],
  eau: ["O"],
  th: ["TH"],
  ch: ["CH"],
  sh: ["CH"],
  ph: ["FF"],
  wh: ["U"],
  ng: ["nn", "kk"],
  ck: ["kk"],
  qu: ["kk", "U"],
  oo: ["U"],
  ee: ["I"],
  ea: ["I"],
  ie: ["I"],
  oa: ["O"],
  oe: ["O"],
  ue: ["U"],
  ui: ["U"],
  ew: ["U"],
  ou: ["aa", "U"],
  ow: ["O", "U"],
  ai: ["E", "I"],
  ay: ["E", "I"],
  ey: ["E", "I"],
  ei: ["E", "I"],
  oi: ["O", "I"],
  oy: ["O", "I"],
  au: ["O"],
  aw: ["O"],
  er: ["E", "RR"],
  ar: ["aa", "RR"],
  or: ["O", "RR"],
};

const LETTERS: Record<string, Viseme> = {
  a: "aa", e: "E", i: "I", o: "O", u: "U", y: "I",
  b: "PP", m: "PP", p: "PP",
  f: "FF", v: "FF",
  d: "DD", t: "DD",
  k: "kk", g: "kk", c: "kk", q: "kk", x: "SS",
  j: "CH",
  s: "SS", z: "SS",
  n: "nn", l: "nn",
  r: "RR", w: "U",
};

const DIGITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

const WEIGHT: Partial<Record<Viseme, number>> = { aa: 1.7, E: 1.4, I: 1.2, O: 1.6, U: 1.3, PP: 1.1, FF: 1, SS: 1 };

function wordToVisemes(word: string): Viseme[] {
  let w = word
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\d/g, (d) => DIGITS[Number(d)])
    .replace(/[^a-z]/g, "");
  if (w.length > 3 && /[^aeiouy]e$/.test(w)) w = w.slice(0, -1); // silent e
  // silent consonant pairs: knife, write, gnome, climb, though
  w = w.replace(/^kn/, "n").replace(/^wr/, "r").replace(/^gn/, "n").replace(/mb$/, "m").replace(/gh$/, "");
  const out: Viseme[] = [];
  for (let i = 0; i < w.length; ) {
    let matched = false;
    for (const len of [4, 3, 2]) {
      const seq = DIGRAPHS[w.slice(i, i + len)];
      if (seq) {
        out.push(...seq);
        i += len;
        matched = true;
        break;
      }
    }
    if (matched) continue;
    const c = w[i];
    if (c === "h") {
      // h is almost never a visible mouth shape on its own
    } else if (c === "x") {
      if (w[i - 1] !== c) out.push("kk", "SS");
    } else if (c === "g" && /[eiy]/.test(w[i + 1] ?? "")) {
      if (w[i - 1] !== c) out.push("CH");
    } else if (w[i - 1] !== c) {
      const v = c === "c" && /[eiy]/.test(w[i + 1] ?? "") ? "SS" : LETTERS[c];
      if (v) out.push(v);
    }
    i++;
  }
  return out;
}

/** Distributes each word's visemes across its measured duration. */
export function buildTimeline(words: WordTiming[]): VisemeEvent[] {
  const events: VisemeEvent[] = [];
  for (const w of words) {
    const seq = wordToVisemes(w.text);
    if (!seq.length) continue;
    const total = seq.reduce((s, v) => s + (WEIGHT[v] ?? 0.85), 0);
    let t = w.start;
    for (const v of seq) {
      const d = ((w.end - w.start) * (WEIGHT[v] ?? 0.85)) / total;
      events.push({ v, start: t, end: t + d });
      t += d;
    }
  }
  return events;
}

/** Rough timings for providers that return none, proportional to word length. */
export function estimateWords(text: string, duration: number, lead = 0.05, tail = 0.2): WordTiming[] {
  const tokens = text.match(/\S+/g) ?? [];
  const cost = tokens.map((t) => t.replace(/[^\p{L}\p{N}]/gu, "").length + 1.5 + (/[.,;:!?…]$/.test(t) ? 4 : 0));
  const total = cost.reduce((a, b) => a + b, 0) || 1;
  const usable = Math.max(0.1, duration - lead - tail);
  let t = lead;
  return tokens.map((tok, i) => {
    const slot = (cost[i] / total) * usable;
    const pause = /[.,;:!?…]$/.test(tok) ? (4 / cost[i]) * slot : 0;
    const word = { text: tok.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""), start: t, end: t + slot - pause };
    t += slot;
    return word;
  });
}
