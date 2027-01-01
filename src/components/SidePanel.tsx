"use client";

import { useEffect, useRef, useState } from "react";
import type { Controller } from "@/engine/conversation/Controller";
import { assistantName } from "@/lib/settings";
import MessageText from "./MessageText";
import SettingsForm from "./SettingsForm";
import { useSlice } from "./useController";

function Transcript({ controller }: { controller: Controller }) {
  const messages = useSlice(controller, (s) => s.messages);
  const name = useSlice(controller, (s) => assistantName(s.settings));
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const count = messages.length;

  useEffect(() => {
    stick.current = true;
  }, [count]);
  useEffect(() => {
    if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [messages]);

  return (
    <div
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
      }}
      className="scroll-thin h-full space-y-3 overflow-y-auto p-4"
    >
      {!count && <p className="pt-8 text-center text-sm text-slate-500">Your conversation will appear here.</p>}
      {/* Very long chats stay fast by rendering the most recent turns. */}
      {messages.slice(-120).map((m) => (
        <div key={m.id} className={m.role === "user" ? "flex flex-col items-end" : "flex flex-col items-start"}>
          <span className="mb-1 px-1 text-[11px] text-slate-500">{m.role === "user" ? "You" : name}</span>
          <div className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${m.role === "user" ? "bg-indigo-500/25 text-indigo-50" : "bg-white/[0.06] text-slate-200"}`}>
            <MessageText controller={controller} message={m} />
          </div>
          {m.role === "assistant" && m.content && m.status !== "streaming" && (
            <div className="mt-1 flex gap-3 px-1 text-[11px] text-slate-500">
              <button className="hover:text-slate-200" onClick={() => void controller.replay(m.id)}>▶ Replay</button>
              {m.status === "interrupted" && <span>Interrupted</span>}
              {m.status === "error" && <span className="text-rose-400">Error</span>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function History({ controller, onPick }: { controller: Controller; onPick: () => void }) {
  const list = useSlice(controller, (s) => s.conversations);
  const current = useSlice(controller, (s) => s.conversationId);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const search = (value: string) => {
    setQuery(value);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void controller.searchHistory(value), 220);
  };

  const saveRename = (id: string) => {
    const clean = draft.trim();
    setEditing(null);
    if (clean) void controller.rename(id, clean);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-2 px-3 pb-2 pt-3">
        <input
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder="Search conversations…"
          aria-label="Search conversations"
          className="w-full rounded-xl border border-white/10 bg-slate-900/70 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-indigo-400"
        />
        <div className="flex gap-2">
          <button className="flex-1 rounded-lg border border-white/10 px-2 py-1.5 text-[11px] text-slate-300 hover:bg-white/5" onClick={() => controller.exportConversation()}>
            Export current (.md)
          </button>
          <button className="flex-1 rounded-lg border border-white/10 px-2 py-1.5 text-[11px] text-slate-300 hover:bg-white/5" onClick={() => void controller.exportAll()}>
            Export all (.json)
          </button>
        </div>
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {!list.length && <p className="pt-8 text-center text-sm text-slate-500">{query ? "Nothing matches that." : "No saved conversations yet."}</p>}
        {list.map((c) => (
          <div key={c.id} className={`group flex items-center rounded-xl ${c.id === current ? "bg-white/10" : "hover:bg-white/5"}`}>
            {editing === c.id ? (
              <div className="flex min-w-0 flex-1 items-center gap-1 px-2 py-1.5">
                <input
                  autoFocus
                  value={draft}
                  maxLength={80}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") saveRename(c.id);
                    if (e.key === "Escape") setEditing(null);
                  }}
                  onBlur={() => saveRename(c.id)}
                  aria-label="Conversation title"
                  className="min-w-0 flex-1 rounded-lg border border-white/15 bg-slate-900/80 px-2 py-1 text-sm text-slate-100 outline-none focus:border-indigo-400"
                />
              </div>
            ) : (
              <button
                className="min-w-0 flex-1 px-3 py-2.5 text-left"
                onClick={() => {
                  void controller.open(c.id);
                  onPick();
                }}
              >
                <span className="flex items-center gap-1.5">
                  {c.pinned && <span aria-label="Pinned" title="Pinned" className="text-[10px] text-amber-300">★</span>}
                  <span className="truncate text-sm text-slate-200">{c.title}</span>
                </span>
                {c.preview && <span className="mt-0.5 block truncate text-[11px] text-slate-500">{c.preview}</span>}
                <span className="text-[11px] text-slate-500">{new Date(c.updatedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
              </button>
            )}
            <div className="flex shrink-0 items-center pr-1">
              <button
                aria-label={c.pinned ? `Unpin conversation: ${c.title}` : `Pin conversation: ${c.title}`}
                title={c.pinned ? "Unpin" : "Pin"}
                className={`px-1.5 py-2 text-sm ${c.pinned ? "text-amber-300" : "text-slate-600 hover:text-amber-200"}`}
                onClick={() => void controller.togglePin(c.id)}
              >
                {c.pinned ? "★" : "☆"}
              </button>
              <button
                aria-label={`Rename conversation: ${c.title}`}
                title="Rename"
                className="px-1.5 py-2 text-xs text-slate-600 hover:text-slate-200"
                onClick={() => {
                  setDraft(c.title);
                  setEditing(c.id);
                }}
              >
                ✎
              </button>
              <button aria-label={`Delete conversation: ${c.title}`} title="Delete" className="px-1.5 py-2 text-xs text-slate-600 hover:text-rose-300" onClick={() => void controller.remove(c.id)}>
                ✕
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const TABS = ["Transcript", "History", "Settings"] as const;

export default function SidePanel({ controller, open, onClose }: { controller: Controller; open: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Transcript");
  return (
    <aside
      inert={!open}
      className={`glass absolute inset-y-0 right-0 z-20 flex w-full max-w-sm flex-col border-y-0 border-r-0 transition-transform duration-300 lg:static lg:shrink-0 ${
        open ? "translate-x-0" : "translate-x-full lg:hidden"
      }`}
    >
      <div className="flex items-center gap-2 p-3">
        <button
          className="flex-1 rounded-xl bg-indigo-500 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-400"
          onClick={() => {
            controller.newConversation();
            setTab("Transcript");
          }}
        >
          + New conversation
        </button>
        <button aria-label="Close panel" className="h-9 w-9 rounded-xl text-slate-400 hover:bg-white/10" onClick={onClose}>✕</button>
      </div>
      <div role="tablist" className="mx-3 grid grid-cols-3 rounded-xl bg-white/5 p-1">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded-lg py-1.5 text-xs font-medium ${tab === t ? "bg-white/12 text-white" : "text-slate-400"}`}>
            {t}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        {tab === "Transcript" && <Transcript controller={controller} />}
        {tab === "History" && <History controller={controller} onPick={() => setTab("Transcript")} />}
        {tab === "Settings" && (
          <div className="scroll-thin h-full overflow-y-auto p-4">
            <SettingsForm controller={controller} />
          </div>
        )}
      </div>
    </aside>
  );
}
