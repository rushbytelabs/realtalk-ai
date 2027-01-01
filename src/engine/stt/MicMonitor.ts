/** Microphone capture with level metering and adaptive voice activity detection. */
export class MicMonitor {
  stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private closed = false;

  async open(onFrame: (level: number, speech: boolean, ms: number) => void, sensitivity = 1) {
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("Unsupported", "NotSupportedError");
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    if (this.closed) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.stream = stream;
    this.ctx = new AudioContext();
    void this.ctx.resume().catch(() => {});
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 1024;
    // High-pass removes rumble and hum before measuring energy.
    const filter = this.ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = 120;
    this.ctx.createMediaStreamSource(stream).connect(filter).connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    let floor = 0.006;
    let last = performance.now();
    this.timer = setInterval(() => {
      analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += v * v;
      const rms = Math.sqrt(sum / data.length);
      const speech = rms > Math.max(0.018, floor * 3) * sensitivity;
      // Follow quiet quickly and loud slowly, so steady noise is learned but speech isn't.
      floor += (rms - floor) * (rms < floor ? 0.2 : speech ? 0.002 : 0.04);
      const now = performance.now();
      onFrame(Math.min(1, rms * 7), speech, now - last);
      last = now;
    }, 40);
  }

  close() {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close().catch(() => {});
    this.stream = null;
    this.ctx = null;
  }
}

export function micErrorMessage(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Microphone access is blocked. Allow it in your browser (or open the app in its own tab), then try again. You can also type.";
  }
  if (name === "NotFoundError") return "No microphone was found. Connect one, or type your message.";
  if (name === "NotReadableError") return "Your microphone is being used by another app.";
  if (name === "NotSupportedError") return "This browser can't capture audio here. Please type instead.";
  return "The microphone could not be started. Please try again.";
}
