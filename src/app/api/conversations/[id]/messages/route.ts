import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import { isUuid, ownerId } from "@/lib/server/owner";

export const dynamic = "force-dynamic";

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const m = await req.json().catch(() => null);
  if (
    !isUuid(id) ||
    !isUuid(m?.id) ||
    !["user", "assistant"].includes(m.role) ||
    typeof m.content !== "string" ||
    m.content.length > 20_000 ||
    !["done", "interrupted", "error"].includes(m.status)
  ) {
    return Response.json({ error: "Invalid message" }, { status: 400 });
  }
  const owner = await ownerId();
  const title = m.content.replace(/\s+/g, " ").slice(0, 60) || "New conversation";
  await db.insert(conversations).values({ id, ownerId: owner, title }).onConflictDoNothing();
  const [convo] = await db.select().from(conversations).where(eq(conversations.id, id));
  if (!convo || convo.ownerId !== owner) return Response.json({ error: "Not found" }, { status: 404 });

  const createdAt = new Date(Number(m.createdAt) || Date.now());
  await db
    .insert(messages)
    .values({ id: m.id, conversationId: id, role: m.role, content: m.content, status: m.status, createdAt })
    .onConflictDoUpdate({
      target: messages.id,
      set: { content: m.content, status: m.status },
      setWhere: eq(messages.conversationId, id),
    });
  await db.update(conversations).set({ updatedAt: sql`now()` }).where(eq(conversations.id, id));
  return Response.json({ ok: true });
}
