import { readFile } from "node:fs/promises";
import path from "node:path";

export const runtime = "nodejs";

interface Asset {
  raw: Buffer;
  etag: string;
}

let asset: Promise<Asset> | null = null;

function load(): Promise<Asset> {
  if (!asset) {
    asset = readFile(path.join(process.cwd(), "public", "avatars", "ava.glb")).then((raw) => ({
      raw,
      etag: `"ava-${raw.byteLength}-${raw.readUInt32LE(8) ^ raw.readUInt32LE(raw.byteLength - 4)}"`,
    }));
    asset.catch(() => (asset = null));
  }
  return asset;
}

/**
 * Serves the avatar model from memory so it is read once and sent with a long-lived
 * immutable cache; the server's normal response compression keeps the transfer small.
 */
export async function GET(req: Request) {
  let a: Asset;
  try {
    a = await load();
  } catch {
    return new Response("Avatar not found", { status: 404 });
  }
  const headers = new Headers({
    "content-type": "model/gltf-binary",
    "cache-control": "public, max-age=31536000, immutable",
    etag: a.etag,
  });
  if (req.headers.get("if-none-match") === a.etag) return new Response(null, { status: 304, headers });
  return new Response(new Uint8Array(a.raw), { headers });
}
