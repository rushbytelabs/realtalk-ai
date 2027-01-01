import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { memories } from "@/db/schema";
import { isUuid, ownerId } from "@/lib/server/owner";

export const dynamic = "force-dynamic";

const LIMIT = 60;

export async function GET() {
  const owner = await ownerId();
  const rows = await db
    .select({ id: memories.id, content: memories.content, createdAt: memories.createdAt })
    .from(memories)
    .where(eq(memories.ownerId, owner))
    .orderBy(desc(memories.createdAt))
    .limit(LIMIT);
  return Response.json(rows);
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const content = typeof body?.content === "string" ? body.content.replace(/\s+/g, " ").trim().slice(0, 400) : "";
  if (!content) return Response.json({ error: "Empty memory" }, { status: 400 });
  const owner = await ownerId();

  const all = await db
    .select({ id: memories.id, content: memories.content })
    .from(memories)
    .where(eq(memories.ownerId, owner))
    .orderBy(asc(memories.createdAt));
  const lower = content.toLowerCase();
  const existing = all.find((m) => m.content.toLowerCase() === lower);
  if (existing) return Response.json({ id: existing.id, content: existing.content, createdAt: new Date() });
  // forget the oldest lines once the memory is full
  for (const old of all.slice(0, Math.max(0, all.length - (LIMIT - 1)))) {
    await db.delete(memories).where(and(eq(memories.id, old.id), eq(memories.ownerId, owner)));
  }

  const [row] = await db
    .insert(memories)
    .values({ id: crypto.randomUUID(), ownerId: owner, content })
    .returning({ id: memories.id, content: memories.content, createdAt: memories.createdAt });
  return Response.json(row);
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!isUuid(id)) return Response.json({ error: "Invalid id" }, { status: 400 });
  const owner = await ownerId();
  await db.delete(memories).where(and(eq(memories.id, id), eq(memories.ownerId, owner)));
  return Response.json({ ok: true });
}
