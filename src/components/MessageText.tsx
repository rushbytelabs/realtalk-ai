"use client";

import { useEffect, useRef } from "react";
import type { Controller } from "@/engine/conversation/Controller";
import type { Message } from "@/lib/types";
import { useSlice } from "./useController";

/** Renders the canonical text, highlighting the word being spoken. */
export default function MessageText({ controller, message, follow }: { controller: Controller; message: Message; follow?: boolean }) {
  const highlight = useSlice(controller, (s) => (s.highlight?.id === message.id ? s.highlight : null));
  const mark = useRef<HTMLElement>(null);

  useEffect(() => {
    // Scroll only the caption box, never the page.
    const el = mark.current;
    const box = el?.closest<HTMLElement>("[data-follow]");
    if (!follow || !el || !box) return;
    const delta = el.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 2;
    if (Math.abs(delta) > box.clientHeight / 3) box.scrollBy({ top: delta, behavior: "smooth" });
  }, [follow, highlight]);

  if (!message.content) {
    return (
      <span className="inline-flex gap-1 align-middle" aria-label="Thinking">
        <i className="dot" />
        <i className="dot" />
        <i className="dot" />
      </span>
    );
  }
  if (!highlight) return <span className="whitespace-pre-wrap">{message.content}</span>;
  const { start, end } = highlight;
  return (
    <span className="whitespace-pre-wrap">
      {message.content.slice(0, start)}
      <mark ref={mark} className="rounded bg-indigo-400/30 text-white shadow-[0_0_0_2px_rgba(129,140,248,0.3)]">
        {message.content.slice(start, end)}
      </mark>
      {message.content.slice(end)}
    </span>
  );
}
