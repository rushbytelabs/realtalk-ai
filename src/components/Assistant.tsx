"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Controller } from "@/engine/conversation/Controller";
import { routeFor } from "@/engine/llm/providers";
import { ACCENTS, assistantName } from "@/lib/settings";
import type { Status } from "@/lib/types";
import Captions from "./Captions";
import CharacterStage from "./CharacterStage";
import CommandPalette from "./CommandPalette";
import Composer from "./Composer";
import SidePanel from "./SidePanel";
import { useController, useSlice } from "./useController";

/** Elements where Space and letter keys belong to the field, not to push-to-talk. */
function isTypingTarget(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && !!t.closest("input, textarea, select, button, a, [contenteditable='true'], [role='dialog']");
}

const LABELS: Record<Status, [string, string]> = {
  idle: ["Ready", "bg-slate-400"],
  listening: ["Listening", "bg-cyan-300 animate-pulse"],
  thinking: ["Thinking", "bg-amber-300 animate-pulse"],
  speaking: ["Speaking", "bg-indigo-400 animate-pulse"],
  interrupted: ["Interrupted", "bg-orange-400"],
  error: ["Something went wrong", "bg-rose-500"],
};

function hexRgb(hex: string): string {
  const n = parseInt(hex.replace("#", ""), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

// A half-second clock shared by every timer chip; only ticks while something is subscribed.
let clockNow = 0;
const clockListeners = new Set<() => void>();
let clockTimer: ReturnType<typeof setInterval> | null = null;

function subscribeClock(cb: () => void) {
  clockNow = Date.now();
  clockListeners.add(cb);
  if (!clockTimer) {
    clockTimer = setInterval(() => {
      clockNow = Date.now();
      clockListeners.forEach((fn) => fn());
    }, 500);
  }
  return () => {
    clockListeners.delete(cb);
    if (!clockListeners.size && clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
  };
}
const noSubscribe = () => () => {};
const readClock = () => clockNow;
const zeroSnapshot = () => 0;

/** Live countdown chips for running timers and reminders. */
function Timers({ controller }: { controller: Controller }) {
  const timers = useSlice(controller, (s) => s.timers);
  const active = timers.length > 0;
  const now = useSyncExternalStore(active ? subscribeClock : noSubscribe, active ? readClock : zeroSnapshot, zeroSnapshot);
  if (!active) return null;
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {timers.map((t) => {
        const left = now ? Math.max(0, t.endsAt - now) : 0;
        const total = Math.ceil(left / 1000);
        const mm = String(Math.floor(total / 60)).padStart(2, "0");
        const ss = String(total % 60).padStart(2, "0");
        return (
          <span key={t.id} role="timer" className="glass rounded-full px-3 py-1 text-xs text-slate-200">
            ⏱ {t.label} · {mm}:{ss}
          </span>
        );
      })}
    </div>
  );
}

function subscribeWide(cb: () => void) {
  const mq = window.matchMedia("(min-width: 1024px)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
const wideSnapshot = () => window.matchMedia("(min-width: 1024px)").matches;

export default function Assistant() {
  const controller = useController();
  const status = useSlice(controller, (s) => s.status);
  const name = useSlice(controller, (s) => assistantName(s.settings));
  const online = useSlice(controller, (s) => s.online);
  const route = useSlice(controller, (s) => routeFor(s.settings, s.server));
  const error = useSlice(controller, (s) => s.error);
  const notice = useSlice(controller, (s) => s.notice);
  const blocked = useSlice(controller, (s) => s.audioBlocked);
  const progress = useSlice(controller, (s) => s.modelProgress);
  const transcribing = useSlice(controller, (s) => s.transcribing);
  const wake = useSlice(controller, (s) => s.wake);
  const accent = useSlice(controller, (s) => s.settings.accent);
  const backdrop = useSlice(controller, (s) => s.settings.backdrop);
  const recording = useSlice(controller, (s) => s.recording);
  // The side panel starts open on wide screens and follows resizes until the user toggles it.
  const wide = useSyncExternalStore(subscribeWide, wideSnapshot, () => true);
  const [panelOverride, setPanelOverride] = useState<boolean | null>(null);
  const panel = panelOverride ?? wide;
  const [palette, setPalette] = useState(false);
  const holdingKey = useRef(false);

  // PWA: register the service worker in browser production builds (needs HTTPS or localhost).
  // The Electron shell ships its own assets and updates with the installer, so it skips this.
  useEffect(() => {
    if (
      process.env.NODE_ENV === "production" &&
      "serviceWorker" in navigator &&
      !/Electron/i.test(navigator.userAgent)
    ) {
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
        return;
      }
      if (e.key === "Escape") {
        if (palette) {
          e.preventDefault();
          setPalette(false);
        } else {
          controller.interrupt();
        }
        return;
      }
      // Hold Space to talk when nothing editable is focused.
      if (e.code === "Space" && !e.repeat && !palette && !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e.target)) {
        e.preventDefault();
        holdingKey.current = true;
        controller.pressTalk();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space" && holdingKey.current) {
        holdingKey.current = false;
        controller.releaseTalk();
      }
    };
    const blur = () => {
      if (holdingKey.current) {
        holdingKey.current = false;
        controller.releaseTalk();
      }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [controller, palette]);

  // The first click/tap/keypress unlocks audio playback and arms the wake word.
  useEffect(() => {
    const arm = () => controller.unlockAudio();
    window.addEventListener("pointerdown", arm, { once: true, capture: true });
    window.addEventListener("keydown", arm, { once: true, capture: true });
    return () => {
      window.removeEventListener("pointerdown", arm, true);
      window.removeEventListener("keydown", arm, true);
    };
  }, [controller]);

  const accentRgb = hexRgb(ACCENTS.find((a) => a.id === accent)?.dot ?? "#6366f1");

  return (
    <div className="relative flex h-dvh overflow-hidden">
      <main className={`stage state-${status} relative min-w-0 flex-1`} style={{ ["--accent" as string]: accentRgb }}>
        <CharacterStage controller={controller} />

        <header className="absolute inset-x-0 top-0 z-10 flex items-start justify-between p-4 sm:p-5">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-white">
              {name} <span className="ml-1 rounded-full border border-white/15 px-2 py-0.5 align-middle text-[10px] font-medium uppercase tracking-widest text-slate-400">AI</span>
            </h1>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400">
              <span className={`h-1.5 w-1.5 rounded-full ${online ? "bg-emerald-400" : "bg-rose-500"}`} />
              {online ? `Connected · ${route === "server" ? "Cloud model" : route === "free" ? "Free model" : "On-device model"}` : "Offline"}
            </p>
            {wake && status === "idle" && (
              <p className="mt-1 flex items-center gap-1.5 text-[11px] text-cyan-200/80">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-300" />
                Say &ldquo;Hey {name}&rdquo;
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {recording && (
              <button
                onClick={controller.stopRecording}
                className="flex items-center gap-1.5 rounded-full border border-rose-400/50 bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-100"
                title="Stop recording and save the clip"
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />
                REC
              </button>
            )}
            <button
              onClick={() => setPalette(true)}
              aria-label="Open command palette"
              title="Commands (Ctrl+K)"
              className="glass hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-xs text-slate-300 sm:flex"
            >
              <span>⌘</span>
              <kbd className="font-sans text-[10px] text-slate-500">Ctrl K</kbd>
            </button>
            <span role="status" className="glass flex items-center gap-2 rounded-full px-3 py-1.5 text-xs text-slate-200">
              <span className={`h-2 w-2 rounded-full ${LABELS[status][1]}`} />
              {transcribing ? "Transcribing" : LABELS[status][0]}
            </span>
            {!panel && (
              <button aria-label="Open history and settings" onClick={() => setPanelOverride(true)} className="glass grid h-9 w-9 place-items-center rounded-full text-slate-200">
                <svg viewBox="0 0 24 24" className="h-4 w-4" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round">
                  <path d="M4 7h16M4 12h16M4 17h16" />
                </svg>
              </button>
            )}
          </div>
        </header>

        {/* stage backdrop layers sit behind the canvas; this wrapper only carries the class */}
        <div aria-hidden className={`stage-backdrop backdrop-${backdrop}`} />

        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-center gap-3 bg-gradient-to-t from-[#05060c] via-[#05060c]/80 to-transparent px-4 pb-4 pt-16 sm:pb-6">
          {progress !== null && <p className="glass rounded-full px-4 py-1.5 text-xs text-slate-200">Downloading on-device model… {Math.round(progress)}%</p>}
          <Timers controller={controller} />
          {blocked && (
            <button onClick={controller.unlockAudio} className="pointer-events-auto rounded-full bg-amber-300 px-4 py-2 text-sm font-medium text-slate-950">
              Tap to enable sound
            </button>
          )}
          {error && (
            <div className="pointer-events-auto max-w-lg rounded-2xl border border-rose-400/30 bg-rose-950/70 px-4 py-2 text-center text-sm text-rose-100">
              <p role="alert">{error}</p>
              {route === "free" && (
                <button className="mt-1 text-xs font-medium underline underline-offset-2" onClick={() => controller.updateSettings({ llmProvider: "device" })}>
                  Switch to the on-device model (about 270 MB download)
                </button>
              )}
            </div>
          )}
          {!error && notice && <p className="max-w-lg text-center text-xs text-amber-200/90">{notice}</p>}
          <Captions controller={controller} />
          <Composer controller={controller} />
        </div>
      </main>
      <SidePanel controller={controller} open={panel} onClose={() => setPanelOverride(false)} />
      {palette && <CommandPalette controller={controller} onClose={() => setPalette(false)} />}
    </div>
  );
}
