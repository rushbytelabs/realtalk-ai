import { cookies } from "next/headers";

/** Anonymous per-browser identity so visitors only see their own conversations. */
export async function ownerId(): Promise<string> {
  const jar = await cookies();
  const existing = jar.get("rt_owner")?.value;
  if (existing && /^[0-9a-f-]{36}$/.test(existing)) return existing;
  const id = crypto.randomUUID();
  // The desktop shell serves the app over plain http on loopback, where Secure cookies are dropped.
  const secure = process.env.NODE_ENV === "production" && process.env.REALTALK_DESKTOP !== "1";
  jar.set("rt_owner", id, {
    httpOnly: true,
    // "none" keeps the cookie working when the app is embedded in a preview frame.
    sameSite: secure ? "none" : "lax",
    secure,
    ...(secure ? { partitioned: true } : {}),
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  });
  return id;
}

export const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
