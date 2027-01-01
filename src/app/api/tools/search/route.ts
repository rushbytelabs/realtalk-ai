export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface SearchHit {
  title: string;
  snippet: string;
  url: string;
}

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

async function ddg(q: string, signal: AbortSignal): Promise<SearchHit[]> {
  const res = await fetch("https://html.duckduckgo.com/html/", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      accept: "text/html,application/xhtml+xml",
      "accept-language": "en-US,en;q=0.9",
      referer: "https://duckduckgo.com/",
    },
    body: new URLSearchParams({ q, b: "" }),
    signal,
  });
  if (!res.ok) return [];
  const html = await res.text();
  const hits: SearchHit[] = [];
  const re = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>|<div[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/div>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && hits.length < 6) {
    let url = decode(m[1]);
    const redirect = url.match(/uddg=([^&]+)/);
    if (redirect) url = decodeURIComponent(redirect[1]);
    if (!/^https?:/i.test(url)) continue;
    const title = decode(m[2]);
    const snippet = decode(m[3] || m[4] || "");
    if (title) hits.push({ title, snippet, url });
  }
  return hits;
}

async function instant(q: string, signal: AbortSignal): Promise<SearchHit[]> {
  const res = await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`, { signal });
  if (!res.ok) return [];
  const d = (await res.json()) as {
    AbstractText?: string;
    AbstractURL?: string;
    Heading?: string;
    RelatedTopics?: { Text?: string; FirstURL?: string }[];
  };
  const hits: SearchHit[] = [];
  if (d.AbstractText) hits.push({ title: d.Heading || q, snippet: d.AbstractText, url: d.AbstractURL || "" });
  for (const r of d.RelatedTopics ?? []) {
    if (r.Text && r.FirstURL) hits.push({ title: r.Text.slice(0, 80), snippet: r.Text, url: r.FirstURL });
    if (hits.length >= 5) break;
  }
  return hits;
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const query = typeof body?.query === "string" ? body.query.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  if (!query) return Response.json({ error: "Empty query" }, { status: 400 });
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(9000)]);
  let hits: SearchHit[] = [];
  try {
    hits = await ddg(query, signal);
  } catch {
    /* fall through to instant answers */
  }
  if (!hits.length) {
    try {
      hits = await instant(query, signal);
    } catch {
      /* nothing */
    }
  }
  return Response.json({ query, hits });
}
