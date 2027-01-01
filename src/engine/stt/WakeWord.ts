import { MicMonitor } from "./MicMonitor";

interface RecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
  length: number;
}

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: ArrayLike<RecognitionResultLike> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionCtor = new () => Recognition;

function ctor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export interface WakeOptions {
  /** Assistant name, evaluated on each start so a rename takes effect. */
  name: () => string;
  language: () => string;
  /** The wake word was heard. */
  onWake: () => void;
  /** Engine started / stopped, with an optional reason to show once. */
  onState: (active: boolean, problem?: string) => void;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * "Hey Ava" detector. Runs a lightweight recogniser on the mic while she is idle;
 * the mic is only held open for as long as the wake-word mode is armed.
 */
export class WakeWord {
  private opts: WakeOptions;
  private mic: MicMonitor | null = null;
  private rec: Recognition | null = null;
  private running = false;
  private generation = 0;
  private cooldownUntil = 0;
  private lastFinal = "";
  private restart: ReturnType<typeof setTimeout> | null = null;
  private failedStarts = 0;
  private failing = false;

  constructor(opts: WakeOptions) {
    this.opts = opts;
  }

  get active() {
    return this.running;
  }

  /** Opens the mic and starts listening for the wake phrase. Returns false if unsupported. */
  async start(): Promise<boolean> {
    if (this.running) return true;
    const Recognition = ctor();
    if (!Recognition) {
      this.opts.onState(false, "Wake word needs a browser with speech recognition (Chrome or Edge).");
      return false;
    }
    const gen = ++this.generation;
    this.running = true;
    const mic = new MicMonitor();
    this.mic = mic;
    try {
      await mic.open(() => {}, 0.7);
    } catch {
      if (gen === this.generation) {
        this.running = false;
        this.mic = null;
      }
      this.opts.onState(false, "Wake word needs microphone access.");
      return false;
    }
    if (gen !== this.generation) return false;
    this.failing = false;
    this.failedStarts = 0;
    this.spawn(gen, Recognition);
    this.opts.onState(true);
    return true;
  }

  private spawn(gen: number, Recognition?: RecognitionCtor) {
    const Ctor = Recognition ?? ctor();
    if (!Ctor || !this.running || gen !== this.generation) return;
    if (this.rec) {
      try {
        this.rec.onresult = this.rec.onerror = this.rec.onend = null;
        this.rec.abort();
      } catch {
        /* already dead */
      }
    }
    const rec = new Ctor();
    rec.lang = this.opts.language() || "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    this.rec = rec;

    rec.onresult = (e) => {
      if (!this.running || gen !== this.generation || performance.now() < this.cooldownUntil) return;
      let interim = "";
      let final = "";
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        const text = r[0]?.transcript ?? "";
        if (r.isFinal) final += text + " ";
        else interim += text + " ";
      }
      if (final.trim()) this.lastFinal = (this.lastFinal + " " + final).slice(-200);
      // Look at what was just said, plus a little recent context for phrases split across results.
      const tail = (this.lastFinal.slice(-80) + " " + interim).toLowerCase();
      if (this.matches(tail)) {
        this.cooldownUntil = performance.now() + 8000;
        this.lastFinal = "";
        this.opts.onWake();
      }
    };

    rec.onerror = (e) => {
      if (gen !== this.generation) return;
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        this.failing = true;
        this.opts.onState(false, "Wake word couldn't use speech recognition. Allow the microphone, or turn it off below.");
        this.stop();
      } else if (e.error === "network" || e.error === "language-not-supported") {
        // Recognition needs the browser's speech service; don't spin on it forever.
        this.failedStarts++;
        if (this.failedStarts >= 3) {
          this.failing = true;
          this.opts.onState(false, "Wake word is unavailable right now (speech service unreachable).");
          this.stop();
        }
      }
    };

    rec.onend = () => {
      if (!this.running || gen !== this.generation || this.rec !== rec) return;
      // Browsers end continuous sessions after a pause; quietly resume unless we're in cooldown.
      const delay = performance.now() < this.cooldownUntil ? 600 : 260;
      if (this.restart) clearTimeout(this.restart);
      this.restart = setTimeout(() => {
        if (!this.running || gen !== this.generation) return;
        try {
          rec.start();
        } catch {
          /* already starting */
        }
      }, delay);
    };

    try {
      rec.start();
    } catch {
      /* onend will retry */
    }
  }

  private matches(text: string): boolean {
    const name = (this.opts.name() || "Ava").trim();
    if (!name) return false;
    const n = escapeRe(name.toLowerCase());
    const lead = "(?:hey|hi|hello|ok|okay|yo|oi|a\\s?y|are\\s+you there)";
    const wake = new RegExp(`\\b${lead}[\\s,]+(?:there[\\s,]+)?${n}\\b|^\\s*${n}\\s*[,.!?]\\s*$`);
    if (wake.test(text)) return true;
    // "Ava" spoken alone at the very end of an interim transcript.
    return new RegExp(`\\b${n}\\s*[,.!?]?\\s*$`).test(text) && text.trim().split(/\s+/).length <= 3;
  }

  /** Temporarily stops the mic (used while a conversation is active). */
  stop() {
    this.generation++;
    this.running = false;
    if (this.restart) clearTimeout(this.restart);
    this.restart = null;
    if (this.rec) {
      try {
        this.rec.onresult = this.rec.onerror = this.rec.onend = null;
        this.rec.abort();
      } catch {
        /* ignore */
      }
      this.rec = null;
    }
    this.mic?.close();
    this.mic = null;
    this.lastFinal = "";
    this.opts.onState(false);
  }
}
