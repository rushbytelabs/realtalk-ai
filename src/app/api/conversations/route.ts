import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import { ownerId } from "@/lib/server/owner";

export const dynamic = "force-dynamic";

/** Lists the owner's conversations, newest first; pinned ones sort to the top. `?q=` also searches message text. */
export async function GET(req: Request) {
  const owner = await ownerId();
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  // Drizzle renders `${conversations.id}` unqualified ("id") inside raw SQL, and inside this subquery
  // that would bind to messages.id instead of conversations.id. Qualify the outer column by hand.
  const preview = sql<string>`coalesce((select m.content from messages m where m.conversation_id = "conversations"."id" order by m.created_at desc limit 1), '')`;
  const needle = `%${q.replace(/[%_]/g, (c) => "\\" + c)}%`;
  const rows = await db
    .select({
      id: conversations.id,
      title: conversations.title,
      pinned: conversations.pinned,
      updatedAt: conversations.updatedAt,
      preview,
    })
    .from(conversations)
    .where(
      q
        ? and(
            eq(conversations.ownerId, owner),
            or(
              ilike(conversations.title, needle),
              sql`exists (select 1 from messages m where m.conversation_id = "conversations"."id" and m.content ilike ${needle})`,
            ),
          )
        : eq(conversations.ownerId, owner),
    )
    .orderBy(desc(conversations.pinned), desc(conversations.updatedAt))
    .limit(200);
  return Response.json(rows.map((r) => ({ ...r, preview: (r.preview || "").replace(/\s+/g, " ").slice(0, 90) })));
}
