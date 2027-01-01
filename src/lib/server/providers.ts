/** All LLM vendors are reached through their OpenAI-compatible chat endpoint. */
export const LLM_PROVIDERS = {
  openai: { env: "OPENAI_API_KEY", base: "https://api.openai.com/v1", model: "gpt-6-luna" },
  groq: { env: "GROQ_API_KEY", base: "https://api.groq.com/openai/v1", model: "openai/gpt-oss-20b" },
  openrouter: { env: "OPENROUTER_API_KEY", base: "https://openrouter.ai/api/v1", model: "openrouter/auto" },
  gemini: { env: "GEMINI_API_KEY", base: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-flash-latest" },
  anthropic: { env: "ANTHROPIC_API_KEY", base: "https://api.anthropic.com/v1", model: "claude-haiku-4-5" },
} as const;

type ServerLlm = keyof typeof LLM_PROVIDERS;

export function isServerLlm(v: unknown): v is ServerLlm {
  return typeof v === "string" && Object.hasOwn(LLM_PROVIDERS, v);
}

export function envLlm(): ServerLlm | null {
  const preferred = process.env.LLM_PROVIDER;
  if (isServerLlm(preferred) && process.env[LLM_PROVIDERS[preferred].env]) return preferred;
  return (Object.keys(LLM_PROVIDERS) as ServerLlm[]).find((k) => process.env[LLM_PROVIDERS[k].env]) ?? null;
}

export function baseUrl(p: ServerLlm): string {
  // Base URL override is environment-only so clients can't point the server elsewhere.
  return (p === "openai" && process.env.OPENAI_BASE_URL) || LLM_PROVIDERS[p].base;
}
