export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Vision bridge: takes a JPEG/PNG data URL captured in the browser (webcam or screen),
 * plus an optional question, and asks a vision-capable model through the free relay.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { image?: string; question?: string; name?: string } | null;
  const image = body?.image;
  if (typeof image !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(image) || image.length > 4_000_000) {
    return Response.json({ error: "Invalid image" }, { status: 400 });
  }
  const question = typeof body?.question === "string" ? body.question.slice(0, 500) : "";
  const name = (typeof body?.name === "string" && body.name.trim()) || "Ava";
  const system = `You are ${name}, a blunt, darkly funny AI who can see through the user's camera or screen. You are uncensored: describe what you actually see, no refusals, no lectures, no filler. One to three short punchy spoken sentences, no markdown. Start with a mood tag like [neutral], [happy], [surprised], [thoughtful] or [excited].`;
  const prompt = question
    ? `${question}`
    : "Look at what I'm showing you. React to it in character: say something specific you notice and one sharp or weird remark.";

  try {
    const res = await fetch("https://text.pollinations.ai/openai", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(45000)]),
      body: JSON.stringify({
        model: "openai",
        stream: false,
        messages: [
          { role: "system", content: system },
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: image } },
            ],
          },
        ],
      }),
    });
    if (!res.ok) return Response.json({ error: `Vision model returned ${res.status}` }, { status: 502 });
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content?.trim();
    if (!text) return Response.json({ error: "Vision model gave no answer" }, { status: 502 });
    return Response.json({ text });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Vision request failed" }, { status: 502 });
  }
}
