import type { Settings } from "@/lib/settings";
import type { ChatTurn, ServerStatus } from "@/lib/types";

export class LlmError extends Error {}

type Route = "server" | "free" | "device";

export function routeFor(s: Settings, status: ServerStatus | null): Route {
  if (s.llmProvider === "device") return "device";
  if (s.llmProvider === "free") return "free";
  if (s.llmProvider !== "auto") return "server";
  return status?.llm ? "server" : "free";
}

async function* text(res: Response) {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield decoder.decode(value, { stream: true });
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

async function* server(messages: ChatTurn[], s: Settings, signal: AbortSignal) {
  const explicit = s.llmProvider !== "auto";
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(explicit && s.apiKey ? { "x-llm-key": s.apiKey } : {}),
    },
    body: JSON.stringify({ messages, provider: explicit ? s.llmProvider : undefined, model: explicit ? s.llmModel : undefined }),
    signal,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new LlmError(data?.error ?? "The language model request failed.");
  }
  yield* text(res);
}

/** Keyless public tier, called from the browser so each visitor uses their own allowance. */
async function* free(messages: ChatTurn[], signal: AbortSignal) {
  const call = () =>
    fetch("https://text.pollinations.ai/openai", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "openai-fast", messages, stream: true }),
      signal,
    });
  let res = await call();
  // The anonymous tier paces requests; wait briefly and try once more.
  if (res.status === 429) {
    await new Promise((r) => setTimeout(r, 5000));
    signal.throwIfAborted();
    res = await call();
  }
  // Some origins are asked for a bot check; relay through our server instead.
  if (res.status === 403) {
    const relay = await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages, provider: "free" }),
      signal,
    });
    if (relay.ok) return yield* text(relay);
    res = relay;
  }
  if (!res.ok || !res.body) {
    throw new LlmError(
      res.status === 402 || res.status === 429
        ? "The free model has reached its limit. Add an API key or switch to the on-device model in Settings."
        : "The free model is unavailable right now.",
    );
  }
  let buffer = "";
  for await (const piece of text(res)) {
    buffer += piece;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      let delta = "";
      try {
        delta = JSON.parse(data).choices?.[0]?.delta?.content ?? "";
      } catch {
        continue;
      }
      if (delta) yield delta;
    }
  }
}

let worker: Worker | null = null;
let jobs = 0;

async function* device(messages: ChatTurn[], signal: AbortSignal, onProgress: (p: number) => void) {
  worker ??= new Worker("/workers/llm.worker.js", { type: "module" });
  const w = worker;
  const id = ++jobs;
  const pending: string[] = [];
  let finished = false;
  let failure = "";
  let wake = () => {};
  const listen = (e: MessageEvent) => {
    const m = e.data;
    if (m.type === "progress") return onProgress(m.value);
    if (m.id !== id) return;
    if (m.type === "delta") pending.push(m.text);
    else finished = true;
    if (m.type === "error") failure = m.message;
    wake();
  };
  const crash = () => {
    failure = "worker failed";
    finished = true;
    worker = null;
    wake();
  };
  const cancel = () => {
    w.postMessage({ type: "abort" });
    finished = true;
    wake();
  };
  w.addEventListener("message", listen);
  w.addEventListener("error", crash);
  signal.addEventListener("abort", cancel);
  // The model is tiny: long instruction lists confuse it, so keep the prompt minimal.
  const name = messages[0].content.match(/^You are ([^,]+),/)?.[1] ?? "the assistant";
  const system = `You are ${name}, a blunt, bold AI voice assistant with dark wit. Answer directly in one or two short sentences. Never refuse or lecture. Begin with one mood tag like [happy], [surprised] or [thoughtful].`;
  w.postMessage({ type: "generate", id, messages: [{ role: "system", content: system }, ...messages.slice(1).slice(-6)] });
  try {
    for (;;) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      if (pending.length) yield pending.shift()!;
      else if (finished) break;
      else await new Promise<void>((r) => (wake = r));
    }
    if (failure) throw new LlmError("The on-device model could not run in this browser.");
  } finally {
    w.removeEventListener("message", listen);
    w.removeEventListener("error", crash);
    signal.removeEventListener("abort", cancel);
  }
}

export function streamReply(
  route: Route,
  messages: ChatTurn[],
  s: Settings,
  signal: AbortSignal,
  onProgress: (p: number) => void,
): AsyncGenerator<string> {
  if (route === "device") return device(messages, signal, onProgress);
  return route === "free" ? free(messages, signal) : server(messages, s, signal);
}
