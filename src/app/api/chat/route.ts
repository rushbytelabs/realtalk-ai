import { baseUrl, envLlm, isServerLlm, LLM_PROVIDERS } from "@/lib/server/providers";
import type { ChatTurn } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    messages?: ChatTurn[];
    provider?: string;
    model?: string;
  } | null;
  const messages = body?.messages;
  if (
    !Array.isArray(messages) ||
    !messages.length ||
    messages.length > 60 ||
    !messages.every((m) => ["system", "user", "assistant"].includes(m?.role) && typeof m.content === "string") ||
    JSON.stringify(messages).length > 100_000
  ) {
    return fail("Invalid conversation payload.", 400);
  }

  if (body?.provider === "free") return relayFree(messages, req.signal);

  const userKey = req.headers.get("x-llm-key")?.trim();
  const provider = isServerLlm(body?.provider) ? body.provider : envLlm();
  if (!provider) return fail("No language model is configured on the server.", 503);
  const cfg = LLM_PROVIDERS[provider];
  const key = userKey || process.env[cfg.env];
  if (!key) return fail(`No API key for ${provider}. Add one in Settings.`, 401);
  const model = body?.model?.trim() || (!userKey && process.env.LLM_MODEL) || cfg.model;

  let upstream: Response;
  try {
    upstream = await fetch(`${baseUrl(provider)}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages,
        stream: true,
        ...(model.includes("gpt-oss") && provider === "groq" ? { reasoning_effort: "low" } : {}),
      }),
      signal: req.signal,
    });
  } catch {
    return fail("Could not reach the language model service.", 502);
  }

  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => "");
    console.error("LLM error", provider, upstream.status, detail.slice(0, 300));
    const reason =
      upstream.status === 401 || upstream.status === 403
        ? "The API key was rejected."
        : upstream.status === 429
          ? "The model provider is rate limiting requests."
          : upstream.status === 404
            ? `Model "${model}" was not found.`
            : "The model provider returned an error.";
    return fail(reason, upstream.status);
  }

  return textDeltas(upstream.body);
}

/** Keyless public tier, used when the browser can't call it directly. */
async function relayFree(messages: ChatTurn[], signal: AbortSignal) {
  const res = await fetch("https://text.pollinations.ai/openai", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "openai-fast", messages, stream: true }),
    signal,
  }).catch(() => null);
  if (!res?.ok || !res.body) return fail("The free model is unavailable right now.", res?.status ?? 502);
  return textDeltas(res.body);
}

/** Converts an OpenAI-style SSE stream into plain text deltas. */
function textDeltas(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return controller.close();
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          let out = "";
          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (data === "[DONE]") {
              if (out) controller.enqueue(encoder.encode(out));
              void reader.cancel();
              return controller.close();
            }
            try {
              out += JSON.parse(data).choices?.[0]?.delta?.content ?? "";
            } catch {
              /* ignore keep-alives */
            }
          }
          if (out) return controller.enqueue(encoder.encode(out));
        }
      } catch (err) {
        controller.error(err);
      }
    },
    cancel() {
      void reader.cancel();
    },
  });

  return new Response(stream, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" },
  });
}
