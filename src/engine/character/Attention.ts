export interface AttentionState {
  /** Pointer position relative to the face, -1..1. +x is the viewer's right, +y is up. */
  x: number;
  y: number;
  /** Pointer is currently over the page. */
  present: boolean;
  /** Seconds since the last pointer, key, wheel or touch interaction. */
  idleFor: number;
  /** True while the user is actively typing. */
  typing: boolean;
  /** True while the user has interacted with the page in the last couple of seconds. */
  active: boolean;
  /** Respect prefers-reduced-motion. */
  reducedMotion: boolean;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Tracks where the user is looking and whether they are busy, for the face to react to. */
export class Attention {
  private host: HTMLElement;
  private x = 0;
  private y = 0;
  private present = false;
  private lastActivity = performance.now();
  private lastKey = -Infinity;
  private reduced = false;
  private motion: MediaQueryList | null = null;

  constructor(host: HTMLElement) {
    this.host = host;
    window.addEventListener("pointermove", this.onMove, { passive: true });
    window.addEventListener("pointerdown", this.onPress, { passive: true });
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("wheel", this.onPress, { passive: true });
    document.documentElement.addEventListener("mouseleave", this.onLeave);
    window.addEventListener("blur", this.onWindowBlur);
    if (typeof window.matchMedia === "function") {
      this.motion = window.matchMedia("(prefers-reduced-motion: reduce)");
      this.reduced = this.motion.matches;
      this.motion.addEventListener?.("change", this.onMotion);
    }
  }

  private onMove = (e: PointerEvent) => {
    const rect = this.host.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    // The face sits around the centre of the stage; eyes are roughly a third of the way down.
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.38;
    this.x = clamp((e.clientX - cx) / (rect.width * 0.46), -1, 1);
    this.y = clamp((cy - e.clientY) / (rect.height * 0.4), -1, 1);
    this.present = true;
    this.lastActivity = performance.now();
  };

  private onPress = () => {
    this.lastActivity = performance.now();
  };

  private onKey = () => {
    const now = performance.now();
    this.lastActivity = now;
    this.lastKey = now;
  };

  private onLeave = () => {
    this.present = false;
  };

  private onWindowBlur = () => {
    this.present = false;
  };

  private onMotion = (e: MediaQueryListEvent) => {
    this.reduced = e.matches;
  };

  state(): AttentionState {
    const now = performance.now();
    return {
      x: this.x,
      y: this.y,
      present: this.present,
      idleFor: (now - this.lastActivity) / 1000,
      typing: now - this.lastKey < 900,
      active: now - this.lastActivity < 2500,
      reducedMotion: this.reduced,
    };
  }

  dispose() {
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerdown", this.onPress);
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("wheel", this.onPress);
    document.documentElement.removeEventListener("mouseleave", this.onLeave);
    window.removeEventListener("blur", this.onWindowBlur);
    this.motion?.removeEventListener?.("change", this.onMotion);
  }
}
