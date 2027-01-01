"use client";

import type { Controller } from "@/engine/conversation/Controller";
import { stageFor } from "@/lib/persona";
import {
  ACCENTS,
  BACKDROPS,
  CHARACTERS,
  EDGE_VOICES,
  ELEVENLABS_VOICES,
  OPENAI_VOICES,
  type CharacterId,
  type Settings,
} from "@/lib/settings";
import { useSlice } from "./useController";

const field = "mt-1 w-full rounded-lg border border-white/10 bg-slate-900/70 px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-400";

function Label({ text, hint, children }: { text: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block text-xs font-medium text-slate-400">
      {text}
      {children}
      {hint && <span className="mt-1 block font-normal leading-snug text-slate-500">{hint}</span>}
    </label>
  );
}

function Toggle({
  checked,
  onChange,
  title,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  hint: string;
}) {
  return (
    <label className="flex items-start gap-3 text-sm text-slate-200">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-4 w-4 accent-indigo-400" />
      <span>
        {title}
        <span className="block text-xs text-slate-500">{hint}</span>
      </span>
    </label>
  );
}

/** Relationship stage + what she remembers about you. */
function Bond({ controller }: { controller: Controller }) {
  const rel = useSlice(controller, (x) => x.relationship);
  const memories = useSlice(controller, (x) => x.memories);
  const memoryOn = useSlice(controller, (x) => x.settings.memory);
  const affinity = rel?.affinity ?? 0;
  const stage = stageFor(affinity);
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
        <div className="flex items-center justify-between text-sm">
          <span className="font-medium text-white">{stage.label}</span>
          <span className="text-xs text-slate-400">{Math.round(affinity)}% warmth</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-indigo-400 transition-all duration-700" style={{ width: `${Math.max(3, Math.min(100, affinity))}%` }} />
        </div>
        <p className="mt-2 text-xs text-slate-500">
          {rel ? `${rel.interactions} turns · ${rel.streak}-day streak${rel.since ? ` · since ${rel.since}` : ""}` : "Talk to her a few times and this fills in."}
        </p>
        <p className="mt-1 text-xs leading-snug text-slate-400">{stage.prompt}</p>
      </div>
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-xs font-medium text-slate-400">Ava&apos;s notes on you ({memories.length})</span>
        </div>
        {!memoryOn && <p className="text-xs text-slate-500">Long-term memory is off, so she isn&apos;t keeping notes.</p>}
        {memoryOn && !memories.length && <p className="text-xs text-slate-500">Nothing yet. Tell her your name, what you like, where you live — she&apos;ll remember.</p>}
        <ul className="space-y-1.5">
          {memories.map((m) => (
            <li key={m.id} className="flex items-start gap-2 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-xs text-slate-300">
              <span className="min-w-0 flex-1 leading-snug">{m.content}</span>
              <button
                type="button"
                aria-label={`Forget: ${m.content}`}
                title="Make her forget this"
                className="shrink-0 text-slate-500 hover:text-rose-300"
                onClick={() => void controller.removeMemory(m.id)}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function SettingsForm({ controller }: { controller: Controller }) {
  const s = useSlice(controller, (x) => x.settings);
  const server = useSlice(controller, (x) => x.server);
  const set = (patch: Partial<Settings>) => controller.updateSettings(patch);
  const keyed = !["auto", "free", "device"].includes(s.llmProvider);

  return (
    <div className="space-y-7">
      <section className="space-y-3">
        <h3 className="heading">Character</h3>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(CHARACTERS) as CharacterId[]).map((id) => (
            <button
              key={id}
              aria-pressed={s.character === id}
              onClick={() => set({ character: id, voice: "auto" })}
              className={`rounded-xl border px-3 py-2.5 text-sm ${s.character === id ? "border-indigo-400 bg-indigo-400/15 text-white" : "border-white/10 text-slate-400"}`}
            >
              {CHARACTERS[id].name}
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="heading">Stage</h3>
        <div>
          <span className="text-xs font-medium text-slate-400">Accent</span>
          <div className="mt-1.5 flex gap-2">
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                type="button"
                aria-label={`Accent: ${a.label}`}
                aria-pressed={s.accent === a.id}
                title={a.label}
                onClick={() => set({ accent: a.id })}
                className={`flex flex-1 flex-col items-center gap-1 rounded-xl border px-2 py-2 text-[11px] text-slate-300 ${s.accent === a.id ? "border-white/40 bg-white/10 text-white" : "border-white/10 hover:bg-white/5"}`}
              >
                <span className="h-4 w-4 rounded-full" style={{ background: a.dot, boxShadow: `0 0 12px ${a.dot}` }} />
                {a.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="text-xs font-medium text-slate-400">Backdrop</span>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {BACKDROPS.map((b) => (
              <button
                key={b.id}
                type="button"
                aria-pressed={s.backdrop === b.id}
                onClick={() => set({ backdrop: b.id })}
                className={`rounded-full border px-3 py-1.5 text-xs ${s.backdrop === b.id ? "border-indigo-400 bg-indigo-400/15 text-white" : "border-white/10 text-slate-400 hover:bg-white/5"}`}
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="heading">Assistant</h3>
        <Label text="Name">
          <input className={field} value={s.assistantName} maxLength={40} placeholder={CHARACTERS[s.character].name} onChange={(e) => set({ assistantName: e.target.value })} />
        </Label>
        <Label text="Personality">
          <select className={field} value={s.personality} onChange={(e) => set({ personality: e.target.value as Settings["personality"] })}>
            <option value="blunt">Blunt &amp; bold (unfiltered)</option>
            <option value="playful">Playful</option>
            <option value="calm">Calm</option>
          </select>
        </Label>
        <Label text="Custom instructions">
          <textarea className={`${field} h-24 resize-none`} value={s.instructions} maxLength={2000} placeholder="e.g. Call me Sam and keep answers short." onChange={(e) => set({ instructions: e.target.value })} />
        </Label>
        <Label text="Intelligence" hint={s.llmProvider === "auto" ? (server?.llm ? `Using the server's ${server.llm} key.` : "Using the free public model (limited daily replies). Add your own key for unlimited use.") : s.llmProvider === "device" ? "Private and unlimited, but noticeably less capable. Downloads about 270 MB on first use." : undefined}>
          <select className={field} value={s.llmProvider} onChange={(e) => set({ llmProvider: e.target.value as Settings["llmProvider"], llmModel: "", apiKey: "" })}>
            <option value="auto">Automatic</option>
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="gemini">Google Gemini</option>
            <option value="groq">Groq</option>
            <option value="openrouter">OpenRouter</option>
            <option value="free">Free public model</option>
            <option value="device">On-device model</option>
          </select>
        </Label>
        {keyed && (
          <>
            <Label text="API key" hint="Stored in this browser and sent only through this app's server to the provider.">
              <input className={field} type="password" autoComplete="off" value={s.apiKey} onChange={(e) => set({ apiKey: e.target.value })} />
            </Label>
            <Label text="Model (optional)">
              <input className={field} value={s.llmModel} placeholder="Provider default" onChange={(e) => set({ llmModel: e.target.value })} />
            </Label>
          </>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="heading">Voice</h3>
        <Label text="Voice engine">
          <select className={field} value={s.ttsProvider} onChange={(e) => set({ ttsProvider: e.target.value as Settings["ttsProvider"], voice: "auto" })}>
            <option value="edge">Microsoft neural (no key)</option>
            {server?.tts.openai && <option value="openai">OpenAI</option>}
            {server?.tts.elevenlabs && <option value="elevenlabs">ElevenLabs</option>}
            <option value="browser">Browser built-in</option>
          </select>
        </Label>
        {(s.ttsProvider === "edge" || s.ttsProvider === "openai") && (
          <Label text="Voice">
            <select className={field} value={s.voice} onChange={(e) => set({ voice: e.target.value })}>
              <option value="auto">Match character</option>
              {s.ttsProvider === "edge"
                ? EDGE_VOICES.map(([id, label]) => <option key={id} value={id}>{label}</option>)
                : OPENAI_VOICES.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </Label>
        )}
        {s.ttsProvider === "elevenlabs" && (
          <Label text="Voice">
            <select className={field} value={s.voice === "auto" ? "" : s.voice} onChange={(e) => set({ voice: e.target.value || "auto" })}>
              {ELEVENLABS_VOICES.map(([id, label]) => <option key={id || "default"} value={id}>{label}</option>)}
            </select>
          </Label>
        )}
        <Label text={`Speed ${s.rate > 0 ? "+" : ""}${s.rate}%`}>
          <input type="range" min={-30} max={40} step={5} value={s.rate} onChange={(e) => set({ rate: Number(e.target.value) })} className="w-full accent-indigo-400" />
        </Label>
        <Label text={`Pitch ${s.pitch > 0 ? "+" : ""}${s.pitch}%`}>
          <input type="range" min={-20} max={20} step={2} value={s.pitch} onChange={(e) => set({ pitch: Number(e.target.value) })} className="w-full accent-indigo-400" />
        </Label>
        <Toggle
          checked={s.voiceStyle}
          onChange={(v) => set({ voiceStyle: v })}
          title="Expressive delivery"
          hint="Mood colours her rate and pitch, ALL-CAPS words get stressed, and ellipses become real pauses."
        />
        <button className="rounded-full border border-white/15 px-4 py-1.5 text-sm text-slate-200 hover:bg-white/5" onClick={() => void controller.send("Say hello and introduce yourself in one sentence.")}>
          Try this voice
        </button>
      </section>

      <section className="space-y-3">
        <h3 className="heading">Listening &amp; presence</h3>
        <Label text="Language">
          <select className={field} value={s.language} onChange={(e) => set({ language: e.target.value })}>
            {[["en-US", "English (US)"], ["en-GB", "English (UK)"], ["es-ES", "Español"], ["fr-FR", "Français"], ["de-DE", "Deutsch"], ["it-IT", "Italiano"], ["pt-BR", "Português"], ["hi-IN", "हिन्दी"], ["ja-JP", "日本語"], ["zh-CN", "中文"], ["ar-SA", "العربية"]].map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </Label>
        <Label text="Speech recognition" hint="Automatic uses your browser's recogniser, then a server or on-device Whisper.">
          <select className={field} value={s.sttEngine} onChange={(e) => set({ sttEngine: e.target.value as Settings["sttEngine"] })}>
            <option value="auto">Automatic</option>
            <option value="browser">Browser</option>
            {server?.stt && <option value="server">Server Whisper</option>}
            <option value="device">On-device Whisper</option>
          </select>
        </Label>
        <Toggle checked={s.handsFree} onChange={(v) => set({ handsFree: v })} title="Hands-free conversation" hint="Listen again after each reply." />
        <Toggle checked={s.bargeIn} onChange={(v) => set({ bargeIn: v })} title="Interrupt by talking" hint="In hands-free mode. Headphones work best." />
        <Toggle checked={s.wakeWord} onChange={(v) => set({ wakeWord: v })} title={`Wake word "Hey ${s.assistantName.trim() || "Ava"}"`} hint="Arms the mic while idle after your first interaction. Uses the browser's speech recognition. Toggle off and on to retry if you denied the mic." />
        <Toggle checked={s.presence} onChange={(v) => set({ presence: v })} title="Reactive presence" hint="She notices tab switches, long absences and furious typing — and says so." />
        <Toggle checked={s.peekHide} onChange={(v) => set({ peekHide: v })} title="Peek and hide" hint="When you go quiet she turns away, folds her arms and peeks back over her shoulder; turns back when you return." />
        <Toggle checked={s.unhingedIdle} onChange={(v) => set({ unhingedIdle: v })} title="Unhinged idle" hint="While you work, Ava mutters weird questions and mock threats out loud." />
      </section>

      <section className="space-y-3">
        <h3 className="heading">Memory, tools &amp; bond</h3>
        <Toggle checked={s.memory} onChange={(v) => set({ memory: v })} title="Long-term memory" hint="She picks up facts you mention and carries them across conversations." />
        <Toggle checked={s.tools} onChange={(v) => set({ tools: v })} title="Web search" hint='Live search for "search for…" and factual questions.' />
        <Toggle checked={s.actions} onChange={(v) => set({ actions: v })} title="Actions" hint='Timers and reminders, "open youtube", clipboard reads and copies, JS snippets, and camera/screen looks.' />
        <Bond controller={controller} />
      </section>
    </div>
  );
}
