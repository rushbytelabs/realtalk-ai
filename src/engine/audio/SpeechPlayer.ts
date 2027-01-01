import { LipSync, CLOSED, type MouthPose } from "@/engine/lipsync/LipSync";
import { buildTimeline, estimateWords } from "@/engine/lipsync/visemes";
import type { Chunk } from "@/lib/text";
import type { Mood, WordTiming } from "@/lib/types";
import { voiceFor, type Settings } from "@/lib/settings";

/** Voice colour per mood, added on top of the user's rate and pitch settings. */
const MOOD_DELIVERY: Record<Mood, { rate: number; pitch: number }> = {
  neutral: { rate: 0, pitch: 0 },
  happy: { rate: 5, pitch: 3 },
  excited: { rate: 9, pitch: 6 },
  sad: { rate: -7, pitch: -5 },
  surprised: { rate: 5, pitch: 7 },
  thoughtful: { rate: -4, pitch: -2 },
  concerned: { rate: -3, pitch: -2 },
};

/** Dramatic beat between sentences, keyed by how the sentence ends. */
function pause_after(text: string): number {
  const t = text.trimEnd();
  if (/\.\.\.|…["'”’)\]]*$/.test(t)) return 430;
  if (/\?["'”’)\]]*$/.test(t)) return 250;
  if (/!["'”’)\]]*$/.test(t)) return 190;
  if (/\.["'”’)\]]*$/.test(t)) return 230;
  return 110;
}

const clamp_style = (n: number) => Math.max(-50, Math.min(50, Math.round(n)));

interface Clip {
  buffer: AudioBuffer;
  words: WordTiming[];
}

export interface SpeechEvents {
  onStart: () => void;
  onWord: (start: number, end: number) => void;
  onNotice: (message: string) => void;
}

export class SpeechPlayer {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private samples = new Float32Array(1024);
  private spectrum = new Uint8Array(512);
  private session: SpeechSession | null = null;
  private recDest: MediaStreamAudioDestinationNode | null = null;
  onBlocked: (blocked: boolean) => void = () => {};

  private context() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.3;
      this.analyser.connect(this.ctx.destination);
      this.ctx.onstatechange = () => this.onBlocked(this.ctx?.state !== "running" && !!this.session);
    }
    return { ctx: this.ctx, analyser: this.analyser! };
  }

  /** Live stream of the assistant's voice for recording clips (canvas video is added by the caller). */
  recordStream(): MediaStream | null {
    try {
      const { ctx, analyser } = this.context();
      if (!this.recDest) {
        this.recDest = ctx.createMediaStreamDestination();
        analyser.connect(this.recDest);
      }
      return this.recDest.stream;
    } catch {
      return null;
    }
  }

  /** True once a user gesture has unlocked audio playback. */
  get unlocked() {
    return this.ctx?.state === "running";
  }

  /** Must be called from a user gesture so browsers allow playback. */
  unlock() {
    const { ctx } = this.context();
    if (ctx.state !== "running") void ctx.resume().then(() => this.onBlocked(false), () => {});
  }

  /** Starts a new utterance; any previous one is cancelled so voices never overlap. */
  begin(settings: Settings, events: SpeechEvents, mood: () => Mood = () => "neutral"): SpeechSession {
    this.stop();
    const { ctx, analyser } = this.context();
    if (ctx.state !== "running") {
      void ctx.resume().catch(() => {});
      setTimeout(() => this.onBlocked(ctx.state !== "running" && !!this.session), 700);
    }
    this.session = new SpeechSession(ctx, analyser, settings, events, mood);
    return this.session;
  }

  stop() {
    this.session?.stop();
    this.session = null;
  }

  /** Current mouth pose, derived from the audio that is actually playing. */
  mouth(): MouthPose {
    const s = this.session;
    if (!s?.playing || !this.ctx || !this.analyser) return CLOSED;
    const { lips, clock, synthetic } = s.playing;
    let rms = 0.1;
    let bands: [number, number, number] = [0, 0, 0];
    if (!synthetic) {
      if (this.ctx.state !== "running") return CLOSED;
      this.analyser.getFloatTimeDomainData(this.samples);
      let sum = 0;
      for (const v of this.samples) sum += v * v;
      rms = Math.sqrt(sum / this.samples.length);
      this.analyser.getByteFrequencyData(this.spectrum);
      const avg = (a: number, b: number) => {
        let n = 0;
        for (let i = a; i < b; i++) n += this.spectrum[i];
        return n / (b - a) / 255;
      };
      bands = [avg(2, 16), avg(16, 64), avg(90, 200)];
    }
    return lips.sample(clock(), rms, bands);
  }
}

export class SpeechSession {
  playing: { lips: LipSync; clock: () => number; synthetic: boolean } | null = null;
  private queue: { chunk: Chunk; clip: Promise<Clip | null> }[] = [];
  private abort = new AbortController();
  private closed = false;
  private stopped = false;
  private wake: (() => void) | null = null;
  private source: AudioBufferSourceNode | null = null;
  private release: (() => void) | null = null;
  private frame = 0;
  private started = false;
  private inFlight = 0;
  private waiting: (() => void)[] = [];
  private done: Promise<void>;
  private ctx: AudioContext;
  private analyser: AnalyserNode;
  private settings: Settings;
  private events: SpeechEvents;
  private mood: () => Mood;
  private useBrowser: boolean;

  constructor(ctx: AudioContext, analyser: AnalyserNode, settings: Settings, events: SpeechEvents, mood: () => Mood) {
    this.ctx = ctx;
    this.analyser = analyser;
    this.settings = settings;
    this.events = events;
    this.mood = mood;
    this.useBrowser = settings.ttsProvider === "browser";
    this.done = this.run();
  }

  /** Voice rate and pitch for the current mood, layered over the user's settings. */
  private delivery() {
    const d = MOOD_DELIVERY[this.mood()];
    return { rate: clamp_style(this.settings.rate + d.rate), pitch: clamp_style(this.settings.pitch + d.pitch) };
  }

  enqueue(chunk: Chunk) {
    if (this.stopped) return;
    // Synthesis starts immediately, ahead of playback.
    this.queue.push({ chunk, clip: this.synthesize(chunk.text) });
    this.wake?.();
  }

  /** Resolves once everything queued has finished playing (or was stopped). */
  finish(): Promise<void> {
    this.closed = true;
    this.wake?.();
    return this.done;
  }

  stop() {
    this.stopped = true;
    this.abort.abort();
    cancelAnimationFrame(this.frame);
    try {
      this.source?.stop();
    } catch {
      /* not started */
    }
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    this.playing = null;
    this.release?.();
    this.waiting.splice(0).forEach((f) => f());
    this.wake?.();
  }

  private async synthesize(text: string): Promise<Clip | null> {
    if (this.useBrowser) return null;
    while (this.inFlight >= 2 && !this.stopped) await new Promise<void>((r) => this.waiting.push(r));
    if (this.stopped) return null;
    this.inFlight++;
    try {
      const s = this.settings;
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, provider: s.ttsProvider, voice: voiceFor(s), ...this.delivery() }),
        signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(30000)]),
      });
      if (!res.ok) throw new Error("tts");
      const data = (await res.json()) as { audio: string; words: WordTiming[] };
      const bytes = Uint8Array.from(atob(data.audio), (c) => c.charCodeAt(0));
      const buffer = await this.ctx.decodeAudioData(bytes.buffer);
      return { buffer, words: data.words };
    } catch {
      if (!this.stopped) this.events.onNotice("Neural voice unavailable, using your browser's voice.");
      return null;
    } finally {
      this.inFlight--;
      this.waiting.shift()?.();
    }
  }

  private async run() {
    for (;;) {
      if (this.stopped) return;
      const item = this.queue.shift();
      if (!item) {
        if (this.closed) return;
        await new Promise<void>((r) => (this.wake = r));
        this.wake = null;
        continue;
      }
      const clip = await item.clip;
      if (this.stopped) return;
      try {
        if (clip) await this.playBuffer(item.chunk, clip);
        else await this.playBrowser(item.chunk);
      } catch {
        this.events.onNotice("Audio playback failed. The full reply is shown as text.");
      }
      this.playing = null;
      cancelAnimationFrame(this.frame);
      if (this.stopped) return;
      // A short beat between sentences: lets the face settle and gives the delivery room to breathe.
      if (this.queue.length > 0 || !this.closed) await this.pause(pause_after(item.chunk.text));
    }
  }

  /** Abortable pause between sentences; stop() wakes it immediately. */
  private pause(ms: number) {
    if (this.stopped || ms <= 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const release = () => {
        clearTimeout(id);
        if (this.release === release) this.release = null;
        resolve();
      };
      const id = setTimeout(release, ms);
      this.release = release;
    });
  }

  private announce() {
    if (!this.started) {
      this.started = true;
      this.events.onStart();
    }
  }

  /** Maps spoken words back to character ranges in the canonical text. */
  private locate(chunk: Chunk, words: WordTiming[]) {
    const hay = chunk.text.toLowerCase();
    let cursor = 0;
    return words.map((w) => {
      const needle = w.text.toLowerCase();
      const at = needle ? hay.indexOf(needle, cursor) : -1;
      if (at < 0 || at - cursor > 40) return null;
      cursor = at + needle.length;
      return [chunk.offset + at, chunk.offset + cursor] as const;
    });
  }

  private track(words: WordTiming[], ranges: ReturnType<SpeechSession["locate"]>, clock: () => number) {
    let last = -1;
    const tick = () => {
      const t = clock();
      let i = last;
      while (i + 1 < words.length && words[i + 1].start <= t) i++;
      if (i !== last) {
        last = i;
        const r = ranges[i];
        if (r) this.events.onWord(r[0], r[1]);
      }
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private playBuffer(chunk: Chunk, clip: Clip) {
    return new Promise<void>((resolve) => {
      const source = this.ctx.createBufferSource();
      source.buffer = clip.buffer;
      source.connect(this.analyser);
      const startAt = this.ctx.currentTime + 0.02;
      const latency = this.ctx.outputLatency || this.ctx.baseLatency || 0;
      const clock = () => this.ctx.currentTime - startAt - latency;
      const words = clip.words.length ? clip.words : estimateWords(chunk.text, clip.buffer.duration);
      // If a provider gives no timestamps the estimate drives shapes and loudness gates them.
      this.playing = { lips: new LipSync(buildTimeline(words)), clock, synthetic: false };
      this.source = source;
      this.release = resolve;
      source.onended = () => {
        source.disconnect();
        this.source = null;
        resolve();
      };
      this.announce();
      this.track(words, this.locate(chunk, words), clock);
      // Neural voices pad each clip with silence; trim it to a natural sentence pause.
      const last = clip.words.at(-1)?.end;
      source.start(startAt, 0, last ? Math.min(clip.buffer.duration, last + 0.14) : clip.buffer.duration);
    });
  }

  /** Fallback voice built into the browser, with word-boundary resynchronisation. */
  private playBrowser(chunk: Chunk) {
    return new Promise<void>((resolve) => {
      if (!("speechSynthesis" in window)) {
        this.events.onNotice("Voice output is not available in this browser.");
        return resolve();
      }
      const u = new SpeechSynthesisUtterance(chunk.text);
      u.lang = this.settings.language;
      const d = this.delivery();
      u.rate = Math.min(2, Math.max(0.5, 1 + d.rate / 100));
      u.pitch = Math.min(2, Math.max(0.5, 1 + d.pitch / 100));
      const voices = speechSynthesis.getVoices();
      u.voice =
        voices.find((v) => v.lang === u.lang && /natural|neural|enhanced|google/i.test(v.name)) ??
        voices.find((v) => v.lang === u.lang) ??
        null;
      const words = estimateWords(chunk.text, (chunk.text.length / 14.5) / u.rate, 0, 0);
      const ranges = this.locate(chunk, words);
      let origin = performance.now();
      const clock = () => (performance.now() - origin) / 1000;
      let settled = false;
      let began = false;
      const end = () => {
        if (settled) return;
        settled = true;
        clearTimeout(noStart);
        clearTimeout(tooLong);
        resolve();
      };
      // Some engines never fire events; don't let the queue hang.
      const noStart = setTimeout(() => {
        if (!began) {
          speechSynthesis.cancel();
          this.events.onNotice("Voice output is unavailable right now. The reply is shown as text.");
          end();
        }
      }, 4000);
      const tooLong = setTimeout(end, 8000 + chunk.text.length * 120);
      this.release = end;
      u.onstart = () => {
        began = true;
        origin = performance.now();
        this.playing = { lips: new LipSync(buildTimeline(words)), clock, synthetic: true };
        this.announce();
        this.track(words, ranges, clock);
      };
      u.onboundary = (e) => {
        const at = chunk.offset + e.charIndex;
        const i = ranges.findIndex((r) => r && r[0] >= at);
        if (i >= 0) origin = performance.now() - words[i].start * 1000;
      };
      u.onend = end;
      u.onerror = end;
      speechSynthesis.speak(u);
    });
  }
}
