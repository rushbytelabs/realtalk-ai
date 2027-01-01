import { envLlm } from "@/lib/server/providers";
import type { ServerStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export function GET() {
  const status: ServerStatus = {
    llm: envLlm(),
    stt: Boolean(process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY),
    tts: {
      edge: true,
      openai: Boolean(process.env.OPENAI_API_KEY),
      elevenlabs: Boolean(process.env.ELEVENLABS_API_KEY),
    },
  };
  return Response.json(status);
}
