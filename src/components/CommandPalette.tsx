"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Controller } from "@/engine/conversation/Controller";
import { ACCENTS, BACKDROPS } from "@/lib/settings";
import { useSlice } from "./useController";

interface Command {
  id: string;
  group: string;
  title: string;
  hint?: string;
  run: () => void;
}

/** Ctrl/Cmd+K launcher for everything the app can do. Mounted only while open. */
export default function CommandPalette({ controller, onClose }: { controller: Controller; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const s = useSlice(controller, (x) => x.settings);
  const recording = useSlice(controller, (x) => x.recording);

  useEffect(() => {
    const id = setTimeout(() => input.current?.focus(), 20);
    return () => clearTimeout(id);
  }, []);

  const commands = useMemo<Command[]>(() => {
    const act = (run: () => void) => () => {
      onClose();
      run();
    };
    const list: Command[] = [
      { id: "new", group: "Session", title: "New conversation", run: act(() => controller.newConversation()) },
      { id: "mic", group: "Session", title: "Talk to Ava (mic)", run: act(() => controller.toggleMic()) },
      { id: "stop", group: "Session", title: "Interrupt / stop", run: act(() => controller.interrupt()) },
      { id: "record", group: "Session", title: recording ? "Stop recording clip" : "Record a clip of Ava", run: act(() => controller.toggleRecording()) },
      { id: "camera", group: "Vision", title: "Look through the camera", hint: "One frame, then released", run: act(() => controller.look("camera")) },
      { id: "screen", group: "Vision", title: "Look at my screen", hint: "One screenshot, then released", run: act(() => controller.look("screen")) },
      { id: "export-md", group: "History", title: "Export current conversation (.md)", run: act(() => controller.exportConversation()) },
      { id: "export-json", group: "History", title: "Export all history (.json)", run: act(() => void controller.exportAll()) },
      { id: "wake", group: "Toggles", title: `Wake word: ${s.wakeWord ? "on" : "off"}`, hint: 'Say "Hey Ava" while idle', run: act(() => controller.updateSettings({ wakeWord: !s.wakeWord })) },
      { id: "presence", group: "Toggles", title: `Reactive presence: ${s.presence ? "on" : "off"}`, run: act(() => controller.updateSettings({ presence: !s.presence })) },
      { id: "peek", group: "Toggles", title: `Peek and hide: ${s.peekHide ? "on" : "off"}`, run: act(() => controller.updateSettings({ peekHide: !s.peekHide })) },
      { id: "memory", group: "Toggles", title: `Long-term memory: ${s.memory ? "on" : "off"}`, run: act(() => controller.updateSettings({ memory: !s.memory })) },
      { id: "tools", group: "Toggles", title: `Web search: ${s.tools ? "on" : "off"}`, run: act(() => controller.updateSettings({ tools: !s.tools })) },
      { id: "actions", group: "Toggles", title: `Actions (timers, clipboard, snippets): ${s.actions ? "on" : "off"}`, run: act(() => controller.updateSettings({ actions: !s.actions })) },
      { id: "idle", group: "Toggles", title: `Unhinged idle: ${s.unhingedIdle ? "on" : "off"}`, run: act(() => controller.updateSettings({ unhingedIdle: !s.unhingedIdle })) },
      ...ACCENTS.map<Command>((a) => ({ id: `accent-${a.id}`, group: "Accent", title: `Accent: ${a.label}`, run: act(() => controller.updateSettings({ accent: a.id })) })),
      ...BACKDROPS.map<Command>((b) => ({ id: `backdrop-${b.id}`, group: "Backdrop", title: `Backdrop: ${b.label}`, run: act(() => controller.updateSettings({ backdrop: b.id })) })),
    ];
    return list;
  }, [controller, onClose, recording, s.actions, s.memory, s.peekHide, s.presence, s.tools, s.unhingedIdle, s.wakeWord]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    const words = q.split(/\s+/);
    return commands.filter((c) => words.every((w) => `${c.group} ${c.title} ${c.hint ?? ""}`.toLowerCase().includes(w)));
  }, [commands, query]);

  // Cursor is clamped on read; filtering resets it in onChange.
  const active = Math.min(cursor, Math.max(0, shown.length - 1));

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    c.run();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 px-4 pt-[12vh] backdrop-blur-sm" onMouseDown={onClose} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="glass w-full max-w-lg overflow-hidden rounded-2xl border border-white/12 bg-[#0b0d1a]/95"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <input
          ref={input}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setCursor(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setCursor(Math.min(Math.max(0, shown.length - 1), active + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setCursor(Math.max(0, active - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              run(shown[active]);
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }
          }}
          placeholder="Type a command…  (accent, record, camera, export…)"
          aria-label="Search commands"
          className="w-full border-b border-white/10 bg-transparent px-4 py-3.5 text-[15px] text-white outline-none placeholder:text-slate-500"
        />
        <div ref={listRef} className="scroll-thin max-h-[52vh] overflow-y-auto p-2">
          {!shown.length && <p className="px-3 py-6 text-center text-sm text-slate-500">No matching command.</p>}
          {shown.map((c, i) => {
            const first = i === 0 || shown[i - 1].group !== c.group;
            return (
              <div key={c.id}>
                {first && <p className="px-3 pb-1 pt-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">{c.group}</p>}
                <button
                  type="button"
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => run(c)}
                  data-active={i === active}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm ${i === active ? "bg-indigo-500/25 text-white" : "text-slate-300 hover:bg-white/5"}`}
                >
                  <span className="truncate">{c.title}</span>
                  {c.hint && <span className="shrink-0 truncate text-[11px] text-slate-500">{c.hint}</span>}
                </button>
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-3 border-t border-white/10 px-4 py-2 text-[11px] text-slate-500">
          <span>↑↓ navigate</span>
          <span>↵ run</span>
          <span>esc close</span>
          <span className="ml-auto">Space hold = talk</span>
        </div>
      </div>
    </div>
  );
}
