import type { Viseme, VisemeEvent } from "./visemes";

export interface MouthPose {
  viseme: Viseme;
  weight: number;
  /** jaw opening, 0..1 */
  jaw: number;
}

export const CLOSED: MouthPose = { viseme: "sil", weight: 0, jaw: 0 };

/** Relative jaw opening of each vowel shape. */
const OPEN: Partial<Record<Viseme, number>> = { aa: 1, O: 0.78, E: 0.66, I: 0.46, U: 0.42 };
/** A little jaw drop under consonants so speech doesn't look clenched. */
const CONSONANT_OPEN: Partial<Record<Viseme, number>> = {
  DD: 0.14,
  nn: 0.14,
  RR: 0.16,
  kk: 0.1,
  TH: 0.1,
  CH: 0.16,
  SS: 0.08,
  FF: 0.06,
  PP: 0.02,
};
const VOWEL_CYCLE: Viseme[] = ["aa", "E", "O", "I", "U"];

/**
 * Combines the viseme timeline (what shape) with the loudness of the audio actually
 * playing (how open). Inside a word the timeline decides the phoneme; the measured
 * level drives the jaw and the emphasis. Between words, and whenever the audio is
 * silent, the mouth closes.
 */
export class LipSync {
  private cursor = 0;
  private level = 0;
  private prevLevel = 0;
  private lastT = -1;
  private fallback: Viseme = "aa";
  private fallbackFlip = false;

  constructor(private readonly events: VisemeEvent[]) {}

  sample(t: number, rms: number, bands: [number, number, number]): MouthPose {
    const dt = this.lastT < 0 ? 1 / 60 : Math.max(0.001, Math.min(0.05, t - this.lastT));
    this.lastT = t;

    this.prevLevel = this.level;
    const target = Math.min(1, Math.max(0, (rms - 0.004) / 0.085));
    // fast attack so syllables land on time, slower release so the mouth doesn't chatter
    this.level += (target - this.level) * (1 - Math.exp(-(target > this.level ? 30 : 16) * dt));
    const level = this.level;
    const attack = Math.max(0, level - this.prevLevel) / dt;

    if (!this.events.length) return this.audioDriven(t, level, attack, bands);
    return this.fromTimeline(t, level);
  }

  private fromTimeline(t: number, level: number): MouthPose {
    const at = t - 0.02; // mouth shapes trail the sound by about 20 ms
    const events = this.events;
    if (this.cursor > 0 && events[this.cursor - 1].end > at) this.cursor = 0;
    while (this.cursor < events.length && events[this.cursor].end <= at) this.cursor++;
    const e = events[this.cursor];
    if (!e || at < e.start - 0.02 || at > e.end + 0.015) return CLOSED;
    if (level < 0.012 || e.v === "sil") return CLOSED;

    const open = OPEN[e.v];
    if (open !== undefined) {
      if (at < e.start) {
        // the window just before a word begins: stay closed until sound arrives
        return CLOSED;
      }
      const jaw = Math.min(1, Math.pow(level, 0.66) * open);
      return { viseme: e.v, weight: 0.9 + 0.1 * Math.min(1, level * 1.4), jaw };
    }

    // consonant slot: lips actually meet on PP/FF even when the voice is loud
    if (e.v === "PP" || e.v === "FF") {
      return { viseme: e.v, weight: Math.min(1, 0.5 + level * 0.75), jaw: 0.02 };
    }
    if (!(e.v in CONSONANT_OPEN)) return CLOSED;
    return { viseme: e.v, weight: 0.62 + level * 0.38, jaw: (CONSONANT_OPEN[e.v] ?? 0.1) * (0.6 + level * 0.6) };
  }

  /** Audio-only path used when the voice service gives no word timings. */
  private audioDriven(t: number, level: number, attack: number, bands: [number, number, number]): MouthPose {
    if (level < 0.02) return CLOSED;
    const [low, mid, high] = bands;

    if (attack > 1.4) {
      // new syllable: choose its shape from the spectral balance, moving to a neighbour
      // of the previous vowel so the mouth clearly articulates
      const next: Viseme = high > 0.07 && high > mid * 1.2 ? "I" : low > mid * 1.15 ? "aa" : low > 0.34 ? "O" : "E";
      this.fallback = next === this.fallback ? (next === "aa" ? "O" : "aa") : next;
      this.fallbackFlip = !this.fallbackFlip;
    }

    if (level < 0.075 && high > mid * 1.2) return { viseme: "SS", weight: 0.55 + level * 1.5, jaw: 0.06 };

    let v = this.fallback;
    if (this.fallbackFlip) v = v === "aa" ? "O" : v === "O" ? "U" : v === "E" ? "I" : VOWEL_CYCLE[Math.floor(t * 9) % VOWEL_CYCLE.length];
    const open = OPEN[v] ?? 1;
    return {
      viseme: v,
      weight: 0.8 + 0.2 * Math.min(1, level * 1.4),
      jaw: Math.min(1, Math.pow(level, 0.72) * open),
    };
  }
}
