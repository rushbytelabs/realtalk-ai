import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import { isUuid, ownerId } from "@/lib/server/owner";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function owned(ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) return null;
  const owner = await ownerId();
  const [row] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.ownerId, owner)));
  return row ?? null;
}

export async function GET(_req: Request, ctx: Ctx) {
  const convo = await owned(ctx);
  if (!convo) return Response.json({ error: "Not found" }, { status: 404 });
  const rows = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, convo.id))
    .orderBy(desc(messages.createdAt), asc(messages.role))
    .limit(200);
  return Response.json(
    rows.reverse().map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      status: m.status,
      createdAt: m.createdAt.getTime(),
    })),
  );
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const convo = await owned(ctx);
  if (!convo) return Response.json({ error: "Not found" }, { status: 404 });
  await db.delete(conversations).where(eq(conversations.id, convo.id));
  return Response.json({ ok: true });
}

/** Rename or pin/unpin a conversation. */
export async function PATCH(req: Request, ctx: Ctx) {
  const convo = await owned(ctx);
  if (!convo) return Response.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => null);
  const patch: { title?: string; pinned?: boolean } = {};
  if (typeof body?.title === "string") {
    const title = body.title.replace(/\s+/g, " ").trim().slice(0, 80);
    if (title) patch.title = title;
  }
  if (typeof body?.pinned === "boolean") patch.pinned = body.pinned;
  if (!Object.keys(patch).length) return Response.json({ error: "Nothing to update" }, { status: 400 });
  await db.update(conversations).set(patch).where(eq(conversations.id, convo.id));
  return Response.json({ ok: true, ...patch });
}
