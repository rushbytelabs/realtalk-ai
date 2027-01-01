"use client";

import { useEffect, useRef, useState } from "react";
import type { CharacterRenderer } from "@/engine/character/CharacterRenderer";
import type { Controller } from "@/engine/conversation/Controller";
import { CHARACTERS } from "@/lib/settings";
import { useSlice } from "./useController";

/** Streams the model into a single ArrayBuffer, reporting byte progress when the size is known. */
async function download(url: string, onProgress: (p: number) => void): Promise<ArrayBuffer> {
  const res = await fetch(url, { priority: "high" } as RequestInit);
  if (!res.ok) throw new Error(`Avatar request failed (${res.status})`);
  const total = Number(res.headers.get("content-length")) || 0;
  if (!res.body) return res.arrayBuffer();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    if (total) onProgress(Math.min(1, loaded / total));
  }
  const out = new Uint8Array(loaded);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out.buffer;
}

export default function CharacterStage({ controller }: { controller: Controller }) {
  const host = useRef<HTMLDivElement>(null);
  const renderer = useRef<CharacterRenderer | null>(null);
  /** The in-flight model download, started before the 3D chunk finishes loading. */
  const source = useRef<{ url: string; promise: Promise<ArrayBuffer> } | null>(null);
  /** increments each time a renderer is created; triggers the model load */
  const [engine, setEngine] = useState(0);
  const [rebuild, setRebuild] = useState(0);
  const [progress, setProgress] = useState(0);
  const [loaded, setLoaded] = useState("");
  const [problem, setProblem] = useState<"" | "webgl" | "model">("");
  const [attempt, setAttempt] = useState(0);
  const character = useSlice(controller, (s) => s.settings.character);
  const ready = useSlice(controller, (s) => s.ready);

  const startDownload = (url: string) => {
    if (source.current?.url !== url) {
      const promise = download(url, (p) => setProgress(p));
      promise.catch(() => {
        if (source.current?.promise === promise) source.current = null;
      });
      source.current = { url, promise };
    }
    return source.current.promise;
  };

  useEffect(() => {
    let disposed = false;
    let instance: CharacterRenderer | null = null;
    let canvas: HTMLCanvasElement | null = null;
    // Start pulling the model immediately: the download overlaps with the renderer chunk and setup.
    startDownload(CHARACTERS[controller.state.settings.character].model);
    // A lost GPU context is recovered by rebuilding the renderer.
    const lost = () => setTimeout(() => !disposed && setRebuild((n) => n + 1), 800);
    void import("@/engine/character/CharacterRenderer").then(({ CharacterRenderer }) => {
      if (disposed || !host.current) return;
      try {
        instance = new CharacterRenderer(host.current, controller.faceInput);
        canvas = host.current.querySelector("canvas");
        canvas?.addEventListener("webglcontextlost", lost);
        renderer.current = instance;
        setLoaded("");
        setEngine((n) => n + 1);
      } catch {
        setProblem("webgl");
      }
    });
    return () => {
      disposed = true;
      canvas?.removeEventListener("webglcontextlost", lost);
      instance?.dispose();
      renderer.current = null;
    };
  }, [controller, rebuild]);

  useEffect(() => {
    const r = renderer.current;
    if (!r || !ready || !engine) return;
    let stale = false;
    setProblem("");
    setProgress(0);
    r.load(startDownload(CHARACTERS[character].model)).then(
      () => !stale && setLoaded(character),
      (err) => {
        console.error("Avatar load failed", err);
        if (!stale) setProblem("model");
      },
    );
    return () => {
      stale = true;
    };
  }, [character, engine, ready, attempt]);

  const loading = !problem && loaded !== character;

  return (
    <div className="absolute inset-0 z-[1]">
      <div
        ref={host}
        role="img"
        aria-label={`Animated 3D face of ${CHARACTERS[character].name}, your virtual AI assistant`}
        className={`absolute inset-0 transition-opacity duration-700 ${loading ? "opacity-0" : "opacity-100"}`}
      />
      {loading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 text-sm text-slate-400">
          <div className="orb h-28 w-28 rounded-full" />
          <p>Waking up {CHARACTERS[character].name}… {progress > 0 && `${Math.round(progress * 100)}%`}</p>
        </div>
      )}
      {problem && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-8 text-center text-sm text-slate-400">
          <div className="orb h-36 w-36 rounded-full" />
          <p>
            {problem === "webgl"
              ? "3D graphics aren't available on this device. Voice and text conversation still work."
              : "The character couldn't be loaded."}
          </p>
          {problem === "model" && (
            <button
              className="rounded-full border border-white/15 px-4 py-1.5 text-slate-200"
              onClick={() => {
                source.current = null;
                setAttempt((n) => n + 1);
              }}
            >
              Retry
            </button>
          )}
        </div>
      )}
    </div>
  );
}
