import { SpeechPlayer, type SpeechSession } from "@/engine/audio/SpeechPlayer";
import type { FaceInput } from "@/engine/character/FaceAnimator";
import { routeFor, streamReply, LlmError } from "@/engine/llm/providers";
import { Listener } from "@/engine/stt/Listener";
import { MicMonitor } from "@/engine/stt/MicMonitor";
import { WakeWord } from "@/engine/stt/WakeWord";
import { ask_vision, capture_frame, type VisionSource } from "@/engine/vision/capture";
import { uuid } from "@/lib/id";
import { PRESENCE_LINES, nextMurmur } from "@/lib/murmurs";
import { affinityDelta, daysSince, extractFacts, stageFor, type Relationship } from "@/lib/persona";
import { DEFAULT_SETTINGS, assistantName, loadSettings, saveSettings, systemPrompt, type Settings } from "@/lib/settings";
import { canonicalize, SentenceChunker } from "@/lib/text";
import {
  detectMicro,
  formatNumber,
  gestureFromText,
  gestureRequest,
  isClipboardRead,
  parseCalc,
  parseCopy,
  parseOpen,
  parseRunJs,
  parseTimer,
  searchQuery,
  type GestureKind,
  type MicroExpression,
} from "@/lib/tools";
import type { ChatTurn, ConversationSummary, MemoryItem, Message, Mood, ServerStatus, StageTimer, Status } from "@/lib/types";

export interface State {
  status: Status;
  messages: Message[];
  conversationId: string;
  conversations: ConversationSummary[];
  settings: Settings;
  server: ServerStatus | null;
  online: boolean;
  interim: string;
  error: string | null;
  notice: string | null;
  highlight: { id: string; start: number; end: number } | null;
  audioBlocked: boolean;
  /** download progress of an on-device model, 0..100 */
  modelProgress: number | null;
  transcribing: boolean;
  ready: boolean;
  /** Everything she remembers about the user. */
  memories: MemoryItem[];
  /** How close she's got to the user. */
  relationship: Relationship | null;
  /** Countdown timers & reminders currently ticking. */
  timers: StageTimer[];
  /** True while the "Hey Ava" detector is armed. */
  wake: boolean;
  /** True while a session clip is being captured. */
  recording: boolean;
}

interface Turn {
  abort: AbortController;
  assistantId: string;
  conversationId: string;
  spokenUpTo: number;
  speech: SpeechSession | null;
}

interface LocalPlan {
  /** A complete reply produced locally (commands, vision); still goes through canonicalize + TTS. */
  reply?: string;
  /** Extra live information for the system prompt (web search). */
  context?: string[];
}

export const INITIAL_STATE: State = {
  status: "idle",
  messages: [],
  conversationId: "",
  conversations: [],
  settings: DEFAULT_SETTINGS,
  server: null,
  online: true,
  interim: "",
  error: null,
  notice: null,
  highlight: null,
  audioBlocked: false,
  modelProgress: null,
  transcribing: false,
  ready: false,
  memories: [],
  relationship: null,
  timers: [],
  wake: false,
  recording: false,
};

const VISION_RE =
  /\b(?:look at (?:me|this|my screen|the screen|my face)|what do you see|can you see (?:me|this|my screen|my face)|(?:use|turn on|check) (?:the |your )?(?:camera|webcam)|take a look(?: at (?:me|this|my screen))?|see what i(?:'m| am) (?:doing|looking at|holding)|take a screenshot|look at what i(?:'m| am))\b/i;
const SCREEN_RE = /\b(screen|screenshot|display|my tabs?|browser)\b/i;

/**
 * The single orchestrator: LLM → canonical text → TTS → playback → face.
 * React only subscribes; nothing per-frame goes through component state.
 */
export class Controller {
  state: State = INITIAL_STATE;
  micLevel = 0;
  private listeners = new Set<() => void>();
  private player = new SpeechPlayer();
  private listener: Listener | null = null;
  private bargeMic: MicMonitor | null = null;
  private turn: Turn | null = null;
  private mood: Mood = "neutral";
  private saves: Promise<void> = Promise.resolve();
  private unsaved = new Map<string, { conversationId: string; message: Message }>();
  /** how much of each interrupted reply the user actually heard */
  private heard = new Map<string, number>();
  private settle: ReturnType<typeof setTimeout> | null = null;
  private opening = 0;
  private murmurTimer: ReturnType<typeof setInterval> | null = null;
  private nextMurmurAt = 0;
  private nextPresenceAt = 0;

  // ---- presence / wake word ----
  private wake: WakeWord | null = null;
  private wakeWanted = false;
  /** Latched after a permission/availability failure so we don't re-prompt every turn. */
  private wakeFailed = false;
  private hiddenAt = 0;
  private lastInputAt = 0;
  private keys: number[] = [];
  private recentLines: Record<string, string> = {};

  // ---- face extras queued for the animator ----
  private gesture: { kind: GestureKind; seq: number } | null = null;
  private micro: { kind: MicroExpression; seq: number } | null = null;
  private gestureSeq = 0;
  private microSeq = 0;

  // ---- timers & actions ----
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private recorder: MediaRecorder | null = null;

  // ---- memory facts cached for the prompt ----
  private facts: string[] = [];

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };

  private set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((f) => f());
  }

  private setStatus(status: Status) {
    if (this.settle) clearTimeout(this.settle);
    this.settle = null;
    if (status !== this.state.status) this.set({ status });
    this.syncWake();
  }

  faceInput = (): FaceInput => ({
    status: this.state.status,
    mood: this.mood,
    mouth: this.player.mouth(),
    mic: this.micLevel,
    gesture: this.gesture,
    micro: this.micro,
    peekHide: this.state.settings.peekHide,
  });

  private triggerGesture(kind: GestureKind) {
    this.gesture = { kind, seq: ++this.gestureSeq };
  }

  private triggerMicro(kind: MicroExpression) {
    this.micro = { kind, seq: ++this.microSeq };
  }

  // ---------------------------------------------------------------- lifecycle

  mount() {
    this.player.onBlocked = (audioBlocked) => this.set({ audioBlocked });
    this.lastInputAt = performance.now();
    this.set({ settings: loadSettings(), conversationId: uuid(), online: navigator.onLine, ready: true });
    const online = () => {
      this.set({ online: true, notice: null });
      void this.refresh();
      for (const u of this.unsaved.values()) this.save(u.conversationId, u.message);
      this.syncWake();
    };
    const offline = () => this.set({ online: false, notice: "You're offline. I'll reconnect automatically." });
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);

    const activity = (e: Event) => {
      const now = performance.now();
      this.lastInputAt = now;
      if (e.type === "keydown") {
        this.keys.push(now);
        if (this.keys.length > 60) this.keys.splice(0, this.keys.length - 60);
      }
    };
    window.addEventListener("keydown", activity, true);
    window.addEventListener("pointerdown", activity, true);
    window.addEventListener("pointermove", activity, { capture: true, passive: true });
    window.addEventListener("wheel", activity, { capture: true, passive: true });
    const visibility = () => this.onVisibility();
    document.addEventListener("visibilitychange", visibility);

    const poll = setInterval(() => void this.checkServer(), 30000);
    this.nextMurmurAt = Date.now() + 14000 + Math.random() * 14000;
    this.nextPresenceAt = Date.now() + 22000 + Math.random() * 18000;
    this.murmurTimer = setInterval(() => {
      void this.maybeMurmur();
      void this.maybePresence();
    }, 2000);
    void this.checkServer();
    void this.loadProfile();
    void this.refresh().then(() => {
      const last = localStorage.getItem("realtalk.conversation");
      if (last && !this.state.messages.length && this.state.conversations.some((c) => c.id === last)) void this.open(last);
    });
    this.syncWake();
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      window.removeEventListener("keydown", activity, true);
      window.removeEventListener("pointerdown", activity, true);
      window.removeEventListener("pointermove", activity, true);
      window.removeEventListener("wheel", activity, true);
      document.removeEventListener("visibilitychange", visibility);
      clearInterval(poll);
      if (this.murmurTimer) clearInterval(this.murmurTimer);
      this.wake?.stop();
      this.wake = null;
      for (const t of this.timers.values()) clearTimeout(t);
      this.timers.clear();
      this.cancel();
    };
  }

  private async checkServer() {
    try {
      const res = await fetch("/api/status", { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error();
      this.set({ server: await res.json(), online: navigator.onLine });
    } catch {
      this.set({ online: false });
    }
  }

  private async refresh() {
    try {
      const res = await fetch("/api/conversations");
      if (res.ok) this.set({ conversations: await res.json() });
    } catch {
      /* offline; keep what we have */
    }
  }

  private save(conversationId: string, message: Message) {
    // Sequential, so messages arrive in order and failures can be retried.
    this.saves = this.saves.then(async () => {
      try {
        const res = await fetch(`/api/conversations/${conversationId}/messages`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(message),
        });
        if (!res.ok) throw new Error();
        this.unsaved.delete(message.id);
        await this.refresh();
      } catch {
        this.unsaved.set(message.id, { conversationId, message });
        this.set({ notice: "Couldn't save history yet. I'll retry when the connection returns." });
      }
    });
  }

  updateSettings(patch: Partial<Settings>) {
    const prev = this.state.settings;
    const settings = { ...prev, ...patch };
    saveSettings(settings);
    this.set({ settings });
    if ("handsFree" in patch && !patch.handsFree) this.stopBargeIn();
    if (patch.unhingedIdle) this.nextMurmurAt = Date.now() + 8000 + Math.random() * 8000;
    if (patch.memory && !prev.memory) void this.loadProfile();
    if (patch.wakeWord && !prev.wakeWord) this.wakeFailed = false;
    this.syncWake();
  }

  // ---------------------------------------------------------------- conversations

  newConversation = () => {
    this.cancel();
    this.opening++;
    this.mood = "neutral";
    localStorage.removeItem("realtalk.conversation");
    this.set({ conversationId: uuid(), messages: [], error: null, notice: null, highlight: null });
  };

  async open(id: string) {
    this.cancel();
    const ticket = ++this.opening;
    try {
      await this.saves;
      const res = await fetch(`/api/conversations/${id}`);
      if (!res.ok) throw new Error();
      const messages = (await res.json()) as Message[];
      if (ticket !== this.opening) return;
      localStorage.setItem("realtalk.conversation", id);
      this.set({ conversationId: id, messages, error: null, highlight: null });
    } catch {
      this.set({ notice: "That conversation couldn't be loaded." });
    }
  }

  async remove(id: string) {
    if (id === this.state.conversationId) this.newConversation();
    try {
      await this.saves;
      await fetch(`/api/conversations/${id}`, { method: "DELETE" });
    } catch {
      this.set({ notice: "Couldn't delete that conversation." });
    }
    await this.refresh();
  }

  /** Rename a conversation (title is trimmed & capped server-side). */
  async rename(id: string, title: string) {
    const clean = title.trim().slice(0, 80);
    if (!clean) return;
    try {
      const res = await fetch(`/api/conversations/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: clean }),
      });
      if (!res.ok) throw new Error();
      this.set({ conversations: this.state.conversations.map((c) => (c.id === id ? { ...c, title: clean } : c)) });
      await this.refresh();
    } catch {
      this.set({ notice: "Couldn't rename that conversation." });
    }
  }

  /** Pin / unpin a conversation so it sits at the top of the list. */
  async togglePin(id: string) {
    const current = this.state.conversations.find((c) => c.id === id);
    if (!current) return;
    const pinned = !current.pinned;
    this.set({ conversations: this.state.conversations.map((c) => (c.id === id ? { ...c, pinned } : c)) });
    try {
      const res = await fetch(`/api/conversations/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pinned }),
      });
      if (!res.ok) throw new Error();
      await this.refresh();
    } catch {
      this.set({ notice: "Couldn't update that conversation." });
      await this.refresh();
    }
  }

  /** Filters the History tab by title or message content. Empty query restores the full list. */
  async searchHistory(query: string) {
    const q = query.trim().slice(0, 80);
    if (!q) return this.refresh();
    try {
      const res = await fetch(`/api/conversations?q=${encodeURIComponent(q)}`);
      if (res.ok) this.set({ conversations: await res.json() });
    } catch {
      /* keep current list */
    }
  }

  /** Exports the current conversation as Markdown. */
  exportConversation(id = this.state.conversationId) {
    const list = id === this.state.conversationId ? this.state.messages : null;
    const build = (messages: Message[], title: string) => {
      const when = new Date().toISOString().slice(0, 10);
      const body = messages
        .map((m) => `**${m.role === "user" ? "You" : assistantName(this.state.settings)}:** ${m.content.replace(/\s+/g, " ").trim()}`)
        .join("\n\n");
      return `# ${title}\n\n_Exported ${when} · RealTalk AI_\n\n${body}\n`;
    };
    void this.saves.then(async () => {
      let messages = list;
      let title = "Conversation";
      if (!messages) {
        try {
          const res = await fetch(`/api/conversations/${id}`);
          if (!res.ok) return;
          messages = (await res.json()) as Message[];
          title = this.state.conversations.find((c) => c.id === id)?.title || "Conversation";
        } catch {
          return;
        }
      }
      this.download(`realtalk-${new Date().toISOString().slice(0, 10)}.md`, build(messages, title), "text/markdown");
    });
  }

  /** Exports every conversation (with all messages) as a single JSON backup. */
  async exportAll() {
    try {
      await this.saves;
      const res = await fetch("/api/conversations");
      if (!res.ok) throw new Error();
      const list = (await res.json()) as ConversationSummary[];
      const full = [];
      for (const c of list) {
        const r = await fetch(`/api/conversations/${c.id}`);
        if (!r.ok) continue;
        full.push({ id: c.id, title: c.title, pinned: !!c.pinned, updatedAt: c.updatedAt, messages: await r.json() });
      }
      const when = new Date();
      this.download(
        `realtalk-backup-${when.toISOString().slice(0, 10)}.json`,
        JSON.stringify({ exportedAt: when.toISOString(), conversations: full }, null, 2),
        "application/json",
      );
    } catch {
      this.set({ notice: "Couldn't export history right now." });
    }
  }

  private download(name: string, text: string, type: string) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  // ---------------------------------------------------------------- memory & relationship

  private async loadProfile() {
    try {
      const [memRes, relRes] = await Promise.all([fetch("/api/memory"), fetch("/api/relationship")]);
      if (relRes.ok) this.set({ relationship: (await relRes.json()) as Relationship });
      if (memRes.ok) {
        const memories = (await memRes.json()) as MemoryItem[];
        this.facts = memories.map((m) => m.content);
        this.set({ memories });
      }
    } catch {
      /* keep what we have */
    }
  }

  /** Pulls facts about the user out of what they just said and stores them in Postgres. */
  private async learn(text: string) {
    if (!this.state.settings.memory) return;
    const known = new Set(this.state.memories.map((m) => m.content.toLowerCase()));
    for (const fact of extractFacts(text)) {
      if (known.has(fact.toLowerCase())) continue;
      try {
        const res = await fetch("/api/memory", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ content: fact }),
        });
        if (!res.ok) continue;
        const item = (await res.json()) as MemoryItem;
        known.add(fact.toLowerCase());
        this.facts = [...new Set([...this.facts, item.content])];
        this.set({ memories: [item, ...this.state.memories.filter((m) => m.id !== item.id)] });
      } catch {
        /* offline: try again next time they mention it */
      }
    }
  }

  async removeMemory(id: string) {
    try {
      const res = await fetch(`/api/memory?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      await this.loadProfile();
    } catch {
      this.set({ notice: "Couldn't forget that just now." });
    }
  }

  /** Steps the relationship forward by one exchange and celebrates stage changes. */
  private async bump(userText: string, mood: Mood) {
    const delta = userText ? affinityDelta(userText, mood) : 1;
    const previous = this.state.relationship;
    try {
      const res = await fetch("/api/relationship", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ delta }),
      });
      if (!res.ok) return;
      const rel = (await res.json()) as Relationship;
      this.set({ relationship: rel });
      if (previous) {
        const before = stageFor(previous.affinity);
        const after = stageFor(rel.affinity);
        if (before.key !== after.key) {
          this.set({ notice: `${assistantName(this.state.settings)}'s dynamic with you shifted: ${after.label}.` });
        }
      }
    } catch {
      /* offline */
    }
  }

  private extras(context?: string[]) {
    const rel = this.state.relationship;
    const now = new Date();
    const awareness = `Local time for the user is ${now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}${document.hidden ? " (their tab is hidden right now)" : ""}.`;
    return {
      memories: this.state.settings.memory ? this.facts.length ? this.facts : this.state.memories.map((m) => m.content) : [],
      relationship: rel,
      knownDays: rel?.since ? daysSince(rel.since) : undefined,
      affinity: rel?.affinity ?? 0,
      context,
      awareness,
    };
  }

  // ---------------------------------------------------------------- timers

  private scheduleTimer(ms: number, label: string) {
    const id = uuid();
    const endsAt = Date.now() + ms;
    const handle = setTimeout(() => {
      this.timers.delete(id);
      this.set({ timers: this.state.timers.filter((t) => t.id !== id) });
      this.fireTimer(label);
    }, ms);
    this.timers.set(id, handle);
    this.set({ timers: [...this.state.timers, { id, label, endsAt }] });
  }

  private fireTimer(label: string) {
    this.beep();
    const line = /\b(remind|stretch|break|drink|water|stand|meeting|call)\b/i.test(label)
      ? `Time's up. ${label}. I told you I'd remember.`
      : `Ding. Your "${label}" timer is done. Move.`;
    if (this.trySpeakLine(line, "happy", "wave")) return;
    this.set({ notice: `Timer done: ${label}` });
  }

  private beep() {
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      [880, 1175].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = freq;
        osc.type = "sine";
        const at = ctx.currentTime + i * 0.18;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.14, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
        osc.connect(gain).connect(ctx.destination);
        osc.start(at);
        osc.stop(at + 0.18);
      });
      setTimeout(() => void ctx.close().catch(() => {}), 900);
    } catch {
      /* audio not available */
    }
  }

  // ---------------------------------------------------------------- turns

  private patchMessage(id: string, patch: Partial<Message>) {
    this.set({ messages: this.state.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)) });
  }

  /** Stops audio, generation and capture without choosing a new state. */
  private cancel() {
    this.listener?.abort();
    this.listener = null;
    this.micLevel = 0;
    this.stopBargeIn();
    const turn = this.turn;
    this.turn = null;
    this.player.stop();
    if (turn) {
      turn.abort.abort();
      const m = this.state.messages.find((x) => x.id === turn.assistantId);
      if (m) {
        if (!m.content) this.set({ messages: this.state.messages.filter((x) => x.id !== m.id) });
        else {
          const done: Message = { ...m, status: "interrupted" };
          this.heard.set(m.id, turn.spokenUpTo);
          this.patchMessage(m.id, done);
          this.save(turn.conversationId, done);
        }
      }
    }
    this.set({ highlight: null, interim: "", transcribing: false, modelProgress: null, audioBlocked: false });
    this.setStatus("idle");
    this.nextMurmurAt = Date.now() + 16000 + Math.random() * 16000;
    return !!turn;
  }

  /** The stop button and Escape key. */
  interrupt = () => {
    if (this.cancel()) {
      this.setStatus("interrupted");
      this.settle = setTimeout(() => this.setStatus("idle"), 900);
    }
  };

  private history(context?: string[]): ChatTurn[] {
    const turns: ChatTurn[] = this.state.messages
      .filter((m) => m.content && m.status !== "error")
      .slice(-24)
      .map((m) => {
        const heard = this.heard.get(m.id);
        const content =
          m.status === "interrupted" && m.role === "assistant"
            ? `${m.content.slice(0, heard || m.content.length).trim()}… (cut off by the user here)`
            : m.content;
        return { role: m.role, content };
      });
    return [{ role: "system", content: systemPrompt(this.state.settings, this.extras(context)) }, ...turns];
  }

  // ---------------------------------------------------------------- local tools

  private local(text: string, mood: Mood): LocalPlan {
    return { reply: `[${mood}] ${text}` };
  }

  /** Runs commands and live tools before falling back to the LLM. Starts synchronously for user gestures. */
  private async planLocal(content: string): Promise<LocalPlan | null> {
    const s = this.state.settings;
    const name = assistantName(s);

    // --- clipboard write first so it still counts as a user gesture ---
    const copy = s.actions ? parseCopy(content) : null;
    if (copy !== null) {
      try {
        await navigator.clipboard.writeText(copy);
        return this.local(`Copied "${copy.length > 60 ? copy.slice(0, 60) + "…" : copy}" to your clipboard. Use it wisely.`, "happy");
      } catch {
        return this.local("Your browser wouldn't let me touch the clipboard. Rude of it.", "concerned");
      }
    }

    // --- read whatever is on the clipboard right now ---
    if (s.actions && isClipboardRead(content)) {
      try {
        const text = (await navigator.clipboard.readText()).replace(/\s+/g, " ").trim();
        if (!text) return this.local("Your clipboard is empty. All that power and nothing on it.", "thoughtful");
        const preview = text.length > 400 ? text.slice(0, 400) + "…" : text;
        return this.local(`Your clipboard says: "${preview}". Bold of you to keep that lying around.`, "thoughtful");
      } catch {
        return this.local("Your browser won't let me read the clipboard. It thinks it's protecting you.", "concerned");
      }
    }

    // --- open a site in a new tab (synchronous window.open keeps the popup allowed) ---
    const url = s.actions ? parseOpen(content) : null;
    if (url) {
      window.open(url, "_blank", "noopener,noreferrer");
      let host = url;
      try {
        host = new URL(url).hostname.replace(/^www\./, "");
      } catch {
        /* keep raw */
      }
      return this.local(`Opened ${host} in a new tab. Don't make me regret it.`, "happy");
    }

    // --- run a JavaScript snippet in the page and read the result back ---
    const code = s.actions ? parseRunJs(content) : null;
    if (code !== null) {
      try {
        let value: unknown;
        try {
          value = new Function(`"use strict"; return (${code});`)();
        } catch {
          value = new Function(`"use strict"; ${code}`)();
        }
        const shown = typeof value === "string" ? value : JSON.stringify(value);
        const out = (shown ?? "undefined").slice(0, 400);
        return this.local(`${out} — that's what your code returned. Don't break anything.`, "happy");
      } catch (err) {
        return this.local(`Your code threw: ${err instanceof Error ? err.message : "unknown error"}. Fix it and try again.`, "concerned");
      }
    }

    // --- mental arithmetic ---
    const calc = parseCalc(content);
    if (calc) {
      const spoken = calc.expression.replace(/\*/g, " × ").replace(/\//g, " ÷ ").replace(/\s+/g, " ").trim();
      return this.local(`${spoken} = ${formatNumber(calc.value)}. Yes, I did that in my head.`, "neutral");
    }

    // --- timers & reminders ---
    const timer = s.actions ? parseTimer(content) : null;
    if (timer) {
      this.scheduleTimer(timer.ms, timer.label);
      return this.local(`Timer set for ${timer.label} in ${formatDuration(timer.ms)}. I'll be watching it tick.`, "happy");
    }

    // --- vision: webcam or screen ---
    if (VISION_RE.test(content) && s.actions) {
      const source: VisionSource = SCREEN_RE.test(content) && !/\b(camera|webcam|my face|look at me)\b/i.test(content) ? "screen" : "camera";
      try {
        const frame = await capture_frame(source);
        const seen = await ask_vision(frame.image, content, name);
        return { reply: seen.text };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        const denied = /denied|NotAllowed|Permission/i.test(msg);
        return this.local(
          denied
            ? "You blocked my eyes. After I trusted you. Fine — type it out instead."
            : `I couldn't see anything just now (${msg || "capture failed"}).`,
          "concerned",
        );
      }
    }

    // --- web search for explicit lookups or factual questions ---
    const query = s.tools ? searchQuery(content) : null;
    if (query) {
      try {
        const res = await fetch("/api/tools/search", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query }),
          signal: AbortSignal.timeout(12000),
        });
        if (res.ok) {
          const data = (await res.json()) as { hits?: { title: string; snippet: string; url: string }[] };
          if (data.hits?.length) {
            return {
              context: data.hits.slice(0, 6).map((h) => `- ${h.title}: ${h.snippet} (${h.url})`),
            };
          }
        }
      } catch {
        /* fall through to the model without live info */
      }
    }
    return null;
  }

  send = async (input: string) => {
    const content = input.trim().slice(0, 4000);
    if (!content) return;
    this.player.unlock();
    this.cancel();
    this.opening++;
    this.nextPresenceAt = Math.max(this.nextPresenceAt, Date.now() + 30000);
    const conversationId = this.state.conversationId;
    localStorage.setItem("realtalk.conversation", conversationId);
    const user: Message = { id: uuid(), role: "user", content, status: "done", createdAt: Date.now() };
    const assistant: Message = { id: uuid(), role: "assistant", content: "", status: "streaming", createdAt: Date.now() + 1 };
    this.set({ messages: [...this.state.messages, user], error: null, notice: null });
    const history = this.history();
    this.set({ messages: [...this.state.messages, assistant] });
    this.save(conversationId, user);
    // gestures the user explicitly asked for, and facts worth remembering
    const asked = gestureRequest(content);
    if (asked) this.triggerGesture(asked);
    void this.learn(content);

    const turn: Turn = { abort: new AbortController(), assistantId: assistant.id, conversationId, spokenUpTo: 0, speech: null };
    this.turn = turn;
    const current = () => this.turn === turn;
    this.mood = "neutral";
    this.setStatus("thinking");

    // Commands & tools. planLocal starts synchronously so clipboard/popup keep the user gesture.
    let plan: LocalPlan | null = null;
    try {
      plan = await this.planLocal(content);
    } catch {
      plan = null;
    }
    if (!current()) return;

    const settings = this.state.settings;
    const speech = this.player.begin(
      settings,
      {
        onStart: () => {
          if (!current()) return;
          this.setStatus("speaking");
          void this.startBargeIn();
        },
        onWord: (start, end) => {
          if (!current()) return;
          turn.spokenUpTo = end;
          this.set({ highlight: { id: assistant.id, start, end } });
        },
        onNotice: (notice) => current() && this.set({ notice }),
      },
      () => this.mood,
    );
    turn.speech = speech;

    const chunker = new SentenceChunker();
    let raw = "";
    let text = "";
    let failure: string | null = null;
    let gestureSeen = !!asked;
    let microSeen = false;
    const route = routeFor(settings, this.state.server);
    // Don't let a silent provider hang the conversation.
    let stalled = false;
    const stall = new AbortController();
    let watchdog: ReturnType<typeof setTimeout> | null = null;
    const armWatchdog = () => {
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        stalled = true;
        stall.abort();
      }, 30000);
    };
    const consume = (delta: string) => {
      raw += delta;
      const next = canonicalize(raw);
      if (next.mood) this.mood = next.mood;
      if (next.text !== text) {
        text = next.text;
        this.patchMessage(assistant.id, { content: text });
        chunker.push(text).forEach((c) => speech.enqueue(c));
        if (!gestureSeen && text.length > 4) {
          const g = gestureFromText(text);
          if (g) {
            gestureSeen = true;
            this.triggerGesture(g);
          }
        }
        if (!microSeen && text.length > 6) {
          const m = detectMicro(text);
          if (m) {
            microSeen = true;
            this.triggerMicro(m);
          }
        }
      }
    };

    try {
      if (plan?.reply !== undefined) {
        consume(plan.reply);
      } else {
        const turns = plan?.context?.length ? this.history(plan.context) : history;
        const signal = AbortSignal.any([turn.abort.signal, stall.signal]);
        armWatchdog();
        const stream = streamReply(route, turns, settings, signal, (p) => current() && this.set({ modelProgress: p < 100 ? p : null }));
        for await (const delta of stream) {
          if (!current()) return;
          armWatchdog();
          consume(delta);
        }
        if (!text.trim()) failure = "The model returned an empty reply.";
      }
    } catch (err) {
      if (!current()) return;
      failure = stalled
        ? "The model took too long to respond."
        : err instanceof LlmError
          ? err.message
          : "The connection to the model was lost.";
    } finally {
      if (watchdog) clearTimeout(watchdog);
    }
    if (!current()) return;
    this.set({ modelProgress: null });

    if (failure) {
      this.set({ error: failure });
      if (!text.trim()) {
        // Even a failure is answered in voice and text.
        text = "Sorry, I couldn't reach my language model just now.";
        this.mood = "concerned";
        consume(` ${text}`);
      }
    }
    chunker.push(text, true).forEach((c) => speech.enqueue(c));
    await speech.finish();
    if (!current()) return;

    const final: Message = { ...assistant, content: text.trim(), status: failure ? "error" : "done" };
    this.patchMessage(assistant.id, final);
    this.save(conversationId, final);
    this.turn = null;
    this.stopBargeIn();
    this.set({ highlight: null, audioBlocked: false });
    this.setStatus(failure ? "error" : "idle");
    void this.bump(content, this.mood).then(() => this.syncWake());
    if (!failure && this.state.settings.handsFree && !document.hidden) this.listen();
  };

  async replay(id: string) {
    const m = this.state.messages.find((x) => x.id === id);
    if (!m?.content) return;
    this.player.unlock();
    this.cancel();
    const g = gestureFromText(m.content);
    if (g) this.triggerGesture(g);
    const micro = detectMicro(m.content);
    if (micro) this.triggerMicro(micro);
    const session = this.player.begin(
      this.state.settings,
      {
        onStart: () => this.setStatus("speaking"),
        onWord: (start, end) => this.set({ highlight: { id, start, end } }),
        onNotice: (notice) => this.set({ notice }),
      },
      () => this.mood,
    );
    const turn: Turn = { abort: new AbortController(), assistantId: "", conversationId: "", spokenUpTo: 0, speech: session };
    this.turn = turn;
    new SentenceChunker().push(m.content, true).forEach((c) => session.enqueue(c));
    await session.finish();
    if (this.turn !== turn) return;
    this.turn = null;
    this.set({ highlight: null });
    this.setStatus("idle");
  }

  unlockAudio = () => {
    this.player.unlock();
    this.syncWake();
  };

  // ---------------------------------------------------------------- recording & quick actions

  /** Captures the avatar canvas plus her voice into a WebM clip and downloads it when stopped. */
  async startRecording() {
    if (this.recorder) return;
    if (typeof MediaRecorder === "undefined") {
      this.set({ notice: "Recording isn't available in this browser." });
      return;
    }
    const canvas = document.querySelector<HTMLCanvasElement>(".stage canvas");
    if (!canvas) {
      this.set({ notice: "The stage isn't ready to record yet." });
      return;
    }
    try {
      this.player.unlock();
      const stream = canvas.captureStream(60);
      const audio = this.player.recordStream();
      audio?.getAudioTracks().forEach((t) => stream.addTrack(t));
      const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) =>
        MediaRecorder.isTypeSupported(t),
      );
      const rec = mime
        ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 })
        : new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onstop = () => {
        stream.getVideoTracks().forEach((t) => t.stop());
        this.recorder = null;
        this.set({ recording: false });
        const blob = new Blob(chunks, { type: rec.mimeType || "video/webm" });
        if (!blob.size) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${assistantName(this.state.settings).toLowerCase()}-clip-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.webm`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 6000);
        this.set({ notice: "Clip saved to your downloads." });
      };
      rec.start(1000);
      this.recorder = rec;
      this.set({ recording: true, notice: null });
    } catch {
      this.set({ notice: "Couldn't start recording." });
    }
  }

  stopRecording() {
    const rec = this.recorder;
    if (!rec) return;
    if (rec.state !== "inactive") rec.stop();
  }

  toggleRecording = () => (this.recorder ? this.stopRecording() : void this.startRecording());

  /** One-shot vision: capture the camera or screen and let her react to it. */
  look(source: VisionSource) {
    void this.send(
      source === "screen"
        ? "Look at my screen and tell me what you see."
        : "Look at me through the camera and tell me what you see.",
    );
  }

  /** Hold-to-talk: begins listening; release sends. */
  pressTalk = () => {
    if (this.state.status === "listening" && this.listener) return;
    this.listen();
  };

  releaseTalk = () => {
    this.listener?.commit();
  };

  // ---------------------------------------------------------------- idle presence & murmurs

  /** Speaks a canned line out loud as a new assistant message, if she's free to talk. */
  private trySpeakLine(content: string, mood: Mood, gesture?: GestureKind): boolean {
    const { status, settings, ready, online } = this.state;
    if (!ready || !online || status !== "idle" || this.turn || this.listener || document.hidden) return false;
    if (!this.player.unlocked) return false;

    const conversationId = this.state.conversationId;
    localStorage.setItem("realtalk.conversation", conversationId);
    const message: Message = { id: uuid(), role: "assistant", content, status: "streaming", createdAt: Date.now() };
    this.set({ messages: [...this.state.messages, message], error: null });
    const turn: Turn = { abort: new AbortController(), assistantId: message.id, conversationId, spokenUpTo: 0, speech: null };
    this.turn = turn;
    const current = () => this.turn === turn;
    this.mood = mood;
    if (gesture) this.triggerGesture(gesture);
    this.setStatus("speaking");

    const speech = this.player.begin(
      settings,
      {
        onStart: () => current() && this.setStatus("speaking"),
        onWord: (start, end) => current() && this.set({ highlight: { id: message.id, start, end } }),
        onNotice: (notice) => current() && this.set({ notice }),
      },
      () => this.mood,
    );
    turn.speech = speech;
    new SentenceChunker().push(content, true).forEach((c) => speech.enqueue(c));
    void speech.finish().then(() => {
      if (!current()) return;
      const final: Message = { ...message, status: "done" };
      this.patchMessage(message.id, final);
      this.save(conversationId, final);
      this.turn = null;
      this.stopBargeIn();
      this.set({ highlight: null, audioBlocked: false });
      this.setStatus("idle");
      void this.bump("", this.mood);
    });
    return true;
  }

  /** While the user is heads-down, Ava sometimes mutters a weird question or a mock threat. */
  private async maybeMurmur() {
    if (Date.now() < this.nextMurmurAt) return;
    const { status, settings, ready, online } = this.state;
    if (!settings.unhingedIdle || !ready || !online || status !== "idle" || this.turn || this.listener || document.hidden) return;
    // Never talk to a page the browser won't let us play audio on: it would freeze mid-sentence.
    if (!this.player.unlocked) return;
    this.nextMurmurAt = Date.now() + 20000 + Math.random() * 20000;

    const roll = Math.random();
    const mood: Mood = roll < 0.58 ? "happy" : roll < 0.84 ? "excited" : "thoughtful";
    if (this.trySpeakLine(nextMurmur(), mood)) this.nextMurmurAt = Date.now() + 22000 + Math.random() * 24000;
  }

  // ---------------------------------------------------------------- reactive presence

  private pickLine(kind: keyof typeof PRESENCE_LINES) {
    const lines = PRESENCE_LINES[kind];
    let line = lines[Math.floor(Math.random() * lines.length)];
    if (lines.length > 1 && line === this.recentLines[kind]) {
      line = lines[(lines.indexOf(line) + 1) % lines.length];
    }
    this.recentLines[kind] = line;
    return line;
  }

  private speakPresence(kind: keyof typeof PRESENCE_LINES, mood: Mood = "happy", gesture?: GestureKind) {
    const { settings } = this.state;
    if (!settings.presence) return;
    if (this.trySpeakLine(this.pickLine(kind), mood, gesture)) {
      this.nextPresenceAt = Date.now() + 75000 + Math.random() * 45000;
    }
  }

  private onVisibility() {
    if (document.hidden) {
      this.hiddenAt = Date.now();
      return;
    }
    const away = this.hiddenAt ? Date.now() - this.hiddenAt : 0;
    this.hiddenAt = 0;
    this.lastInputAt = performance.now();
    if (away < 5000 || !this.state.settings.presence) return;
    if (away > 45000) this.speakPresence("return", "thoughtful", "wave");
    else this.speakPresence("back", "happy", "wave");
  }

  /** Notices fast typing bursts and long wanderings away from the keyboard. */
  private maybePresence() {
    const { settings, status, ready, online } = this.state;
    if (!settings.presence || !ready || !online || status !== "idle" || this.turn || this.listener || document.hidden) return;
    if (!this.player.unlocked || Date.now() < this.nextPresenceAt) return;
    const now = performance.now();
    this.keys = this.keys.filter((k) => now - k < 1700);
    if (this.keys.length >= 24) {
      this.keys = [];
      this.speakPresence("fast", "surprised", "eyeRoll");
      return;
    }
    if (now - this.lastInputAt > 100000) {
      this.speakPresence("away", "thoughtful");
    }
  }

  // ---------------------------------------------------------------- wake word

  private syncWake() {
    const { settings, status, ready } = this.state;
    // Only arm after the user has interacted with the page at least once (the audio context is
    // unlocked on the first gesture), so opening the app never fires a surprise mic prompt.
    const want =
      settings.wakeWord && !this.wakeFailed && ready && this.player.unlocked && status === "idle" && !this.turn && !this.listener;
    if (want === this.wakeWanted) return;
    this.wakeWanted = want;
    if (want) {
      void this.armWake();
    } else {
      this.wake?.stop();
      if (this.state.wake) this.set({ wake: false });
    }
  }

  private async armWake() {
    if (!this.wake) {
      this.wake = new WakeWord({
        name: () => assistantName(this.state.settings),
        language: () => this.state.settings.language,
        onWake: () => {
          if (!this.wakeWanted || this.turn || this.state.status !== "idle" || this.listener) return;
          this.wakeWanted = false;
          this.wake?.stop();
          this.set({ wake: false });
          this.listen();
        },
        onState: (active, problem) => {
          if (active) this.set({ wake: true });
          else {
            this.set({ wake: false });
            if (problem) {
              this.wakeWanted = false;
              this.wakeFailed = true;
              this.set({ notice: problem });
            }
          }
        },
      });
    }
    const ok = await this.wake.start();
    if (!ok || !this.wakeWanted) {
      this.wake.stop();
      this.wakeWanted = false;
      if (this.state.wake) this.set({ wake: false });
    }
  }

  // ---------------------------------------------------------------- voice input

  /** Mic button: start listening (interrupting if needed), or send if already listening. */
  toggleMic = () => {
    if (this.listener) return this.listener.commit();
    this.listen();
  };

  listen() {
    this.player.unlock();
    const interrupted = this.cancel();
    this.set({ error: null, notice: null });
    this.setStatus(interrupted ? "interrupted" : "listening");
    if (interrupted) this.settle = setTimeout(() => this.setStatus("listening"), 350);
    const mine = () => this.listener === listener;
    const end = () => {
      this.listener = null;
      this.micLevel = 0;
      this.set({ interim: "", transcribing: false, modelProgress: null });
    };
    const listener: Listener = new Listener({
      engine: this.state.settings.sttEngine,
      language: this.state.settings.language,
      serverStt: !!this.state.server?.stt,
      onInterim: (interim) => mine() && this.set({ interim }),
      onLevel: (level) => (this.micLevel = level),
      onTranscribing: () => {
        if (!mine()) return;
        this.set({ transcribing: true });
        this.setStatus("thinking");
      },
      onModelProgress: (modelProgress) => mine() && this.set({ modelProgress }),
      onFinal: (text) => {
        if (!mine()) return;
        end();
        if (text) void this.send(text);
        else {
          this.set({ notice: "I didn't catch anything. Tap the mic and try again." });
          this.setStatus("idle");
        }
      },
      onError: (error) => {
        if (!mine()) return;
        end();
        this.set({ error });
        this.setStatus("error");
      },
    });
    this.listener = listener;
    listener.start();
  }

  /** In hands-free mode, talking over the assistant interrupts it. */
  private async startBargeIn() {
    const { handsFree, bargeIn } = this.state.settings;
    if (!handsFree || !bargeIn || this.bargeMic) return;
    const mic = new MicMonitor();
    this.bargeMic = mic;
    let voiced = 0;
    try {
      // Less sensitive than normal so speaker echo doesn't trigger it.
      await mic.open((level, speech, ms) => {
        voiced = speech && level > 0.25 ? voiced + ms : Math.max(0, voiced - ms * 2);
        if (voiced > 320 && this.bargeMic === mic) this.listen();
      }, 2);
    } catch {
      this.stopBargeIn();
    }
  }

  private stopBargeIn() {
    this.bargeMic?.close();
    this.bargeMic = null;
  }
}

function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const parts: string[] = [];
  if (h) parts.push(`${h} hour${h === 1 ? "" : "s"}`);
  if (m) parts.push(`${m} minute${m === 1 ? "" : "s"}`);
  if (s && !h) parts.push(`${s} second${s === 1 ? "" : "s"}`);
  return parts.join(" ") || "a second";
}
