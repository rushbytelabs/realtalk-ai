import { MicMonitor, micErrorMessage } from "./MicMonitor";
import type { SttEngine } from "@/lib/settings";

export interface ListenOptions {
  engine: SttEngine;
  language: string;
  serverStt: boolean;
  onInterim: (text: string) => void;
  onLevel: (level: number) => void;
  onTranscribing: () => void;
  onModelProgress: (p: number | null) => void;
  /** Empty string means nothing was heard. */
  onFinal: (text: string) => void;
  onError: (message: string) => void;
}

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

const SILENCE_MS = 1200;
const NO_SPEECH_MS = 9000;

let whisper: Worker | null = null;
let whisperJob = 0;

async function transcribeOnDevice(blob: Blob, language: string, onProgress: (p: number | null) => void) {
  const ctx = new AudioContext();
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer()).finally(() => ctx.close());
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();
  const audio = (await offline.startRendering()).getChannelData(0);
  whisper ??= new Worker("/workers/whisper.worker.js", { type: "module" });
  const w = whisper;
  const id = ++whisperJob;
  return new Promise<string>((resolve, reject) => {
    const done = (fn: () => void) => {
      w.removeEventListener("message", listen);
      w.removeEventListener("error", crash);
      onProgress(null);
      fn();
    };
    const listen = (e: MessageEvent) => {
      if (e.data.type === "progress") return onProgress(e.data.value);
      if (e.data.id !== id) return;
      done(() => (e.data.type === "done" ? resolve(e.data.text) : reject(new Error(e.data.message))));
    };
    const crash = () => {
      whisper = null;
      done(() => reject(new Error("worker failed")));
    };
    w.addEventListener("message", listen);
    w.addEventListener("error", crash);
    w.postMessage({ id, audio, language }, [audio.buffer]);
  });
}

/** One listening session: capture, detect silence, transcribe. */
export class Listener {
  private mic = new MicMonitor();
  private recognition: Recognition | null = null;
  private recorder: MediaRecorder | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dead = false;
  private text = "";
  private opts: ListenOptions;
  private commitNow: () => void = () => {};

  constructor(opts: ListenOptions) {
    this.opts = opts;
  }

  start() {
    const w = window as unknown as Record<string, new () => Recognition>;
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    const { engine } = this.opts;
    if (Ctor && (engine === "auto" || engine === "browser")) void this.startBrowser(Ctor);
    else void this.startRecorder();
  }

  /** Stop listening and send whatever was captured. */
  commit() {
    this.commitNow();
  }

  abort() {
    this.dead = true;
    this.release();
  }

  private release() {
    if (this.timer) clearTimeout(this.timer);
    if (this.recognition) {
      this.recognition.onend = null;
      this.recognition.onresult = null;
      this.recognition.onerror = null;
      this.recognition.abort();
      this.recognition = null;
    }
    if (this.recorder && this.recorder.state !== "inactive") {
      this.recorder.onstop = null;
      this.recorder.stop();
    }
    this.recorder = null;
    this.mic.close();
    this.opts.onLevel(0);
  }

  private finish(text: string) {
    if (this.dead) return;
    this.dead = true;
    this.release();
    this.opts.onFinal(text.trim());
  }

  private fail(message: string) {
    if (this.dead) return;
    this.dead = true;
    this.release();
    this.opts.onError(message);
  }

  private arm(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.finish(this.text), ms);
  }

  private async startBrowser(Ctor: new () => Recognition) {
    this.commitNow = () => this.finish(this.text);
    // Phones can't share the microphone between recognition and metering.
    if (!/Android|iPhone|iPad/i.test(navigator.userAgent)) {
      try {
        await this.mic.open((level, speech) => {
          this.opts.onLevel(level);
          // Still talking: postpone the end-of-turn timer.
          if (speech && level > 0.2 && this.text) this.arm(SILENCE_MS);
        });
      } catch (err) {
        return this.fail(micErrorMessage(err));
      }
    }
    if (this.dead) return this.mic.close();

    let previous = "";
    let restarts = 0;
    const rec = new Ctor();
    this.recognition = rec;
    rec.lang = this.opts.language;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let current = "";
      for (let i = 0; i < e.results.length; i++) current += e.results[i][0].transcript;
      this.text = `${previous} ${current}`.trim();
      this.opts.onInterim(this.text);
      if (!this.mic.stream) this.opts.onLevel(0.3 + Math.random() * 0.4);
      this.arm(e.results[e.results.length - 1]?.isFinal ? SILENCE_MS : SILENCE_MS + 700);
    };
    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      // If our own capture works, the permission is fine and only the speech service is refusing.
      if (e.error === "not-allowed" && !this.mic.stream) return this.fail(micErrorMessage(new DOMException("", "NotAllowedError")));
      if (e.error === "audio-capture" && !this.mic.stream) return this.fail(micErrorMessage(new DOMException("", "NotFoundError")));
      // Vendor speech service unreachable: record and transcribe ourselves.
      if (this.opts.engine === "auto") {
        rec.onend = null;
        rec.abort();
        this.recognition = null;
        this.mic.close();
        this.mic = new MicMonitor();
        if (this.timer) clearTimeout(this.timer);
        void this.startRecorder();
      } else this.fail("Browser speech recognition is unavailable. Choose another engine in Settings.");
    };
    rec.onend = () => {
      if (this.dead) return;
      if (restarts++ > 6) return this.finish(this.text);
      previous = this.text;
      try {
        rec.start();
      } catch {
        this.finish(this.text);
      }
    };
    try {
      rec.start();
      this.arm(NO_SPEECH_MS);
    } catch {
      this.fail("Speech recognition could not start. Please try again.");
    }
  }

  private async startRecorder() {
    let heard = 0;
    let quiet = 0;
    let total = 0;
    const stop = () => {
      if (this.recorder?.state === "recording") this.recorder.stop();
      else if (!this.recorder) this.finish("");
    };
    this.commitNow = () => {
      heard = Math.max(heard, 1000);
      stop();
    };
    try {
      await this.mic.open((level, speech, ms) => {
        this.opts.onLevel(level);
        total += ms;
        if (speech) {
          heard += ms;
          quiet = 0;
        } else quiet += ms;
        if ((heard > 200 && quiet > SILENCE_MS) || total > 60000 || (heard <= 200 && total > NO_SPEECH_MS)) stop();
      });
    } catch (err) {
      return this.fail(micErrorMessage(err));
    }
    if (this.dead || !this.mic.stream) return this.mic.close();
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(this.mic.stream);
    this.recorder = recorder;
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = async () => {
      this.mic.close();
      this.opts.onLevel(0);
      if (this.dead) return;
      if (heard <= 200) return this.finish("");
      this.opts.onTranscribing();
      const blob = new Blob(chunks, { type: recorder.mimeType });
      try {
        const useServer = this.opts.serverStt && this.opts.engine !== "device";
        let text: string;
        if (useServer) {
          const form = new FormData();
          form.set("file", blob, "speech");
          form.set("language", this.opts.language);
          const res = await fetch("/api/stt", { method: "POST", body: form });
          if (!res.ok) throw new Error("stt");
          text = (await res.json()).text;
        } else {
          text = await transcribeOnDevice(blob, this.opts.language, (p) => !this.dead && this.opts.onModelProgress(p));
        }
        this.finish(text);
      } catch {
        this.fail("I couldn't transcribe that. Check your connection and try again.");
      }
    };
    recorder.start(250);
  }
}
