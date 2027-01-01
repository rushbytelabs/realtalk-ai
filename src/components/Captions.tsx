"use client";

import { useEffect, useRef } from "react";
import type { Controller } from "@/engine/conversation/Controller";
import { assistantName } from "@/lib/settings";
import MessageText from "./MessageText";
import { useSlice } from "./useController";

/** The live exchange, overlaid beneath the face. */
export default function Captions({ controller }: { controller: Controller }) {
  const messages = useSlice(controller, (s) => s.messages);
  const interim = useSlice(controller, (s) => s.interim);
  const status = useSlice(controller, (s) => s.status);
  const name = useSlice(controller, (s) => assistantName(s.settings));
  const box = useRef<HTMLDivElement>(null);

  const listening = status === "listening";
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  const reply = messages.at(-1)?.role === "assistant" ? messages.at(-1) : undefined;

  useEffect(() => {
    if (status !== "speaking" && box.current) box.current.scrollTop = status === "idle" ? 0 : box.current.scrollHeight;
  }, [reply?.content, interim, status]);

  return (
    <div ref={box} data-follow className={`scroll-thin pointer-events-auto w-full ${reply || listening ? "max-h-[24dvh]" : "max-h-[45dvh]"} max-w-2xl overflow-y-auto px-2 text-center`} aria-live="polite">
      {listening ? (
        <p className="text-lg text-cyan-100 sm:text-xl">{interim || <span className="text-slate-400">I&apos;m listening…</span>}</p>
      ) : reply ? (
        <>
          {lastUser && <p className="mb-1.5 line-clamp-2 text-sm text-slate-400">You: {lastUser.content}</p>}
          <p className="text-base leading-relaxed text-slate-100 sm:text-lg">
            <span className="sr-only">{name}: </span>
            <MessageText controller={controller} message={reply} follow />
          </p>
        </>
      ) : (
        <>
          <p className="text-xl font-light text-slate-100 sm:text-2xl">Hi, I&apos;m {name}.</p>
          <p className="mt-1 text-sm text-slate-400">A virtual AI assistant. Type or tap the mic, and I&apos;ll answer out loud.</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {["How are you?", "Explain artificial intelligence.", "Help me plan my day."].map((q) => (
              <button key={q} onClick={() => void controller.send(q)} className="glass rounded-full px-3.5 py-1.5 text-sm text-slate-300 transition hover:text-white">
                {q}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
