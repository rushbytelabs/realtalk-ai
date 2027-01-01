"use client";

import { useEffect, useRef, useState } from "react";
import type { Controller } from "@/engine/conversation/Controller";
import { useSlice } from "./useController";

const BARS = 28;

/** Microphone / voice activity meter, animated directly on the DOM. */
function Activity({ controller }: { controller: Controller }) {
  const ref = useRef<HTMLDivElement>(null);
  const status = useSlice(controller, (s) => s.status);
  const active = status === "listening" || status === "speaking";

  useEffect(() => {
    const bars = ref.current?.children;
    if (!bars) return;
    const rest = () => Array.from(bars).forEach((b) => ((b as HTMLElement).style.transform = "scaleY(0.12)"));
    if (!active) return rest();
    let frame = 0;
    let smooth = 0;
    const tick = (now: number) => {
      const level = status === "listening" ? controller.micLevel : controller.faceInput().mouth.jaw * 2.4;
      smooth += (level - smooth) * 0.3;
      for (let i = 0; i < bars.length; i++) {
        const shape = Math.sin((Math.PI * (i + 0.5)) / bars.length);
        const wave = 0.65 + 0.35 * Math.sin(now / 90 + i * 0.9);
        (bars[i] as HTMLElement).style.transform = `scaleY(${Math.min(1, 0.12 + smooth * shape * wave * 1.4)})`;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, status, controller]);

  return (
    <div ref={ref} aria-hidden className="flex h-6 items-center justify-center gap-[3px]">
      {Array.from({ length: BARS }, (_, i) => (
        <span
          key={i}
          className={`h-6 w-[3px] rounded-full ${status === "listening" ? "bg-cyan-300" : status === "speaking" ? "bg-indigo-300" : "bg-white/20"}`}
          style={{ transform: "scaleY(0.12)" }}
        />
      ))}
    </div>
  );
}

const miniBtn =
  "grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-300 transition hover:bg-white/15 hover:text-white disabled:opacity-35";

export default function Composer({ controller }: { controller: Controller }) {
  const [draft, setDraft] = useState("");
  const status = useSlice(controller, (s) => s.status);
  const ready = useSlice(controller, (s) => s.ready);
  const recording = useSlice(controller, (s) => s.recording);
  const listening = status === "listening";
  const busy = status === "speaking" || status === "thinking";
  const holdAt = useRef(0);
  /** A touch hold already started/stopped the mic; swallow the click that follows. */
  const touchHandled = useRef(false);

  const endHold = () => {
    touchHandled.current = true;
    if (performance.now() - holdAt.current > 50) controller.releaseTalk();
  };

  return (
    <div className="pointer-events-auto w-full max-w-2xl">
      <Activity controller={controller} />
      <form
        className="glass mt-2 flex items-center gap-1.5 rounded-full p-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          void controller.send(draft);
          setDraft("");
        }}
      >
        <button
          type="button"
          onClick={() => {
            if (touchHandled.current) {
              touchHandled.current = false;
              return;
            }
            controller.toggleMic();
          }}
          onPointerDown={(e) => {
            if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
            holdAt.current = performance.now();
            if (!listening) controller.pressTalk();
          }}
          onPointerUp={(e) => {
            if (e.pointerType === "touch" || e.pointerType === "pen") endHold();
          }}
          onPointerCancel={(e) => {
            if (e.pointerType === "touch" || e.pointerType === "pen") {
              touchHandled.current = true;
            }
          }}
          disabled={!ready}
          aria-pressed={listening}
          aria-label={listening ? "Finish and send" : busy ? "Interrupt and speak" : "Speak (hold Space or hold on touch)"}
          title={listening ? "Finish and send" : busy ? "Interrupt and speak" : "Speak · hold Space, or hold on touch"}
          className={`grid h-12 w-12 shrink-0 place-items-center rounded-full transition ${
            listening ? "mic-live bg-cyan-400 text-slate-950" : "bg-white/10 text-white hover:bg-white/20"
          }`}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
          </svg>
        </button>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={listening ? "Listening…" : "Type a message"}
          aria-label="Message"
          maxLength={4000}
          className="min-w-0 flex-1 bg-transparent px-2 text-[15px] text-white outline-none placeholder:text-slate-500"
        />
        <button
          type="button"
          onClick={() => controller.look("camera")}
          disabled={!ready || busy || listening}
          aria-label="Let Ava look at you through the camera"
          title="Let Ava look at you (one camera frame)"
          className={`${miniBtn} hidden sm:grid`}
        >
          <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2l1-1.6h6.6l1 1.6h1.2A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z" />
            <circle cx="12" cy="12.4" r="3.2" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => controller.look("screen")}
          disabled={!ready || busy || listening}
          aria-label="Let Ava look at your screen"
          title="Let Ava look at your screen (one screenshot)"
          className={`${miniBtn} hidden sm:grid`}
        >
          <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4.5" width="18" height="12" rx="2" />
            <path d="M8.5 20h7M12 16.5V20" />
          </svg>
        </button>
        <button
          type="button"
          onClick={controller.toggleRecording}
          disabled={!ready}
          aria-pressed={recording}
          aria-label={recording ? "Stop recording clip" : "Record a clip of Ava"}
          title={recording ? "Stop recording and save the clip" : "Record a clip (video + voice)"}
          className={`${miniBtn} ${recording ? "bg-rose-500/90 text-white hover:bg-rose-500" : ""}`}
        >
          {recording ? (
            <span className="h-3 w-3 rounded-[3px] bg-current" />
          ) : (
            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.7">
              <circle cx="12" cy="12" r="6.5" fill="currentColor" fillOpacity="0.85" stroke="none" />
            </svg>
          )}
        </button>
        {(busy || listening) && (
          <button type="button" onClick={controller.interrupt} aria-label="Stop" title="Stop (Esc)" className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/15 text-rose-300 hover:bg-rose-400/10">
            <span className="h-3 w-3 rounded-[3px] bg-current" />
          </button>
        )}
        <button
          type="submit"
          disabled={!draft.trim() || !ready}
          aria-label="Send"
          className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-indigo-500 text-white transition hover:bg-indigo-400 disabled:opacity-35"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 19V5M6 11l6-6 6 6" />
          </svg>
        </button>
      </form>
    </div>
  );
}
