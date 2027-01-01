import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { relationships } from "@/db/schema";
import { ownerId } from "@/lib/server/owner";

export const dynamic = "force-dynamic";

function dayKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

async function read(owner: string) {
  const [row] = await db.select().from(relationships).where(eq(relationships.ownerId, owner));
  const today = dayKey();
  return row ?? { ownerId: owner, affinity: 0, interactions: 0, streak: 1, lastDay: today, since: today, updatedAt: new Date() };
}

export async function GET() {
  const row = await read(await ownerId());
  return Response.json({
    affinity: row.affinity,
    interactions: row.interactions,
    streak: row.streak,
    lastDay: row.lastDay,
    since: row.since || row.lastDay,
    updatedAt: row.updatedAt,
  });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const delta = Math.max(-20, Math.min(20, Math.round(Number(body?.delta) || 0)));
  const owner = await ownerId();
  const prev = await read(owner);
  const today = dayKey();
  let streak = prev.streak || 1;
  if (prev.lastDay && prev.lastDay !== today) {
    const yesterday = dayKey(new Date(Date.now() - 86400000));
    streak = prev.lastDay === yesterday ? streak + 1 : 1;
  }
  const since = prev.since || today;
  const next = {
    ownerId: owner,
    affinity: Math.max(0, Math.min(100, prev.affinity + delta)),
    interactions: prev.interactions + 1,
    streak,
    lastDay: today,
    since,
    updatedAt: new Date(),
  };
  await db
    .insert(relationships)
    .values(next)
    .onConflictDoUpdate({
      target: relationships.ownerId,
      set: {
        affinity: next.affinity,
        interactions: next.interactions,
        streak: next.streak,
        lastDay: next.lastDay,
        since: next.since,
        updatedAt: sql`now()`,
      },
    });
  return Response.json({
    affinity: next.affinity,
    interactions: next.interactions,
    streak: next.streak,
    lastDay: next.lastDay,
    since: next.since,
    updatedAt: next.updatedAt,
  });
}
