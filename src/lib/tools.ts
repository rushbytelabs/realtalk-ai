export type GestureKind = "wave" | "shrug" | "eyeRoll" | "chin" | "hairToss";
export type MicroExpression = "wry" | "amused" | "annoyed" | "curious" | "smug";

const SITES: Record<string, string> = {
  youtube: "https://www.youtube.com",
  google: "https://www.google.com",
  github: "https://github.com",
  gmail: "https://mail.google.com",
  reddit: "https://www.reddit.com",
  twitter: "https://x.com",
  x: "https://x.com",
  spotify: "https://open.spotify.com",
  whatsapp: "https://web.whatsapp.com",
  wikipedia: "https://www.wikipedia.org",
  maps: "https://www.google.com/maps",
  netflix: "https://www.netflix.com",
  twitch: "https://www.twitch.tv",
  instagram: "https://www.instagram.com",
  linkedin: "https://www.linkedin.com",
  chatgpt: "https://chatgpt.com",
  discord: "https://discord.com/app",
  amazon: "https://www.amazon.com",
  translate: "https://translate.google.com",
  calendar: "https://calendar.google.com",
  drive: "https://drive.google.com",
  notion: "https://www.notion.so",
};

const unquote = (s: string) => s.trim().replace(/^["'`“”‘’]|["'`“”‘’]$/g, "").trim();

/** Turns "youtube", "my github" or a full domain into a safe http(s) URL. */
function resolveUrl(input: string): string | null {
  const t = unquote(input)
    .replace(/^(?:the\s+|my\s+|a\s+new\s+tab\s+(?:with|for)\s+)/i, "")
    .replace(/[.!?,]+$/, "")
    .trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t)) {
    try {
      return new URL(t).toString();
    } catch {
      return null;
    }
  }
  if (/^[\w-]+(\.[\w-]+)+(?:\/\S*)?$/.test(t) && !/\s/.test(t)) {
    try {
      return new URL("https://" + t).toString();
    } catch {
      return null;
    }
  }
  const key = t.toLowerCase().replace(/\s+/g, "");
  return SITES[key] ?? null;
}

/** "open youtube", "go to github.com" → URL, otherwise null. */
export function parseOpen(text: string): string | null {
  const m = text.trim().match(/^(?:open|go to|launch|visit|pull up)\s+(.+?)[?.!]*$/i);
  if (!m) return null;
  // "open the pod bay doors" style lines are conversation, not commands.
  if (/^(?:up|it|that|this|me|a|an)\b/i.test(m[1])) return null;
  return resolveUrl(m[1]);
}

/** Explicit "search for X" or an information-seeking question that is better answered with live data. */
export function searchQuery(text: string): string | null {
  const t = text.trim();
  const explicit = t.match(/^(?:search(?: the web| the internet| online)?(?: for)?|look up|google|web search|find out(?: about)?)\s+(.+?)[?.!]*$/i);
  if (explicit && explicit[1].trim().length > 1) return explicit[1].trim();
  if (/\b(your|you|my|me|i|we|us|our)\b/i.test(t)) return null;
  const q = t.match(
    /^(?:who|what|what's|whats|when|where|why|how|which|tell me about)\s+(?:is|are|was|were|did|does|do|has|have|had|will|can|the|a|an|much|many|to|old|far|tall|long|big|happened|won|invented|wrote|made)\b/i,
  );
  if (q && t.length > 8 && t.split(/\s+/).length >= 3) return t.replace(/[?!.]+$/, "");
  return null;
}

const UNITS: Record<string, number> = {
  second: 1,
  seconds: 1,
  sec: 1,
  secs: 1,
  s: 1,
  minute: 60,
  minutes: 60,
  min: 60,
  mins: 60,
  m: 60,
  hour: 3600,
  hours: 3600,
  hr: 3600,
  hrs: 3600,
  h: 3600,
};

/** "set a timer for 5 minutes", "remind me in 2 minutes to stretch" */
export function parseTimer(text: string): { ms: number; label: string } | null {
  const t = text.trim();
  if (!/\b(timer|remind me|reminder|set .*timer)\b/i.test(t)) return null;
  const m = t.match(/(\d+(?:\.\d+)?)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)\b/i);
  if (!m) return null;
  const unit = m[2].toLowerCase();
  const mult = UNITS[unit];
  if (!mult) return null;
  const amount = Number(m[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const after = t.slice((m.index ?? 0) + m[0].length);
  let label = after.replace(/^\s*(?:to|about|that|for|and|saying|so)\b/i, "").replace(/^[\s,.:;-]+/, "").trim();
  if (!label) {
    const lm = t.match(/remind me to (.+?)(?:\s+in\s+\d|\s+\d+\s*(?:seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)\b|$)/i);
    if (lm) label = lm[1].trim();
  }
  if (!label) {
    const fm = t.match(/timer\s+(?:for|named|called)\s+(.+?)(?:\s+(?:in|for)\s+\d|$)/i);
    if (fm) label = fm[1].trim();
  }
  label = label.replace(/^["'`]|["'`]$/g, "").slice(0, 80) || "timer";
  const ms = Math.max(1000, Math.min(24 * 3600 * 1000, amount * mult * 1000));
  return { ms, label };
}

/** Recursive-descent arithmetic so no eval is needed. */
function evaluate(src: string): number | null {
  let i = 0;
  const s = src.replace(/\s+/g, "");
  const peek = () => s[i];
  const number = (): number | null => {
    if (peek() === "(") {
      i++;
      const v = expr();
      if (v === null || peek() !== ")") return null;
      i++;
      return v;
    }
    if (peek() === "-") {
      i++;
      const v = number();
      return v === null ? null : -v;
    }
    if (peek() === "+") {
      i++;
      return number();
    }
    const m = s.slice(i).match(/^\d+(?:\.\d+)?/);
    if (!m) return null;
    i += m[0].length;
    return Number(m[0]);
  };
  const power = (): number | null => {
    const base = number();
    if (base === null) return null;
    if (peek() === "^") {
      i++;
      const exp = power();
      if (exp === null) return null;
      return Math.pow(base, exp);
    }
    return base;
  };
  const term = (): number | null => {
    let v = power();
    if (v === null) return null;
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = s[i++];
      const r = power();
      if (r === null) return null;
      if ((op === "/" || op === "%") && r === 0) return null;
      v = op === "*" ? v * r : op === "/" ? v / r : v % r;
    }
    return v;
  };
  const expr = (): number | null => {
    let v = term();
    if (v === null) return null;
    while (peek() === "+" || peek() === "-") {
      const op = s[i++];
      const r = term();
      if (r === null) return null;
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };
  const out = expr();
  return out !== null && i === s.length && Number.isFinite(out) ? out : null;
}

export function parseCalc(text: string): { expression: string; value: number } | null {
  let t = text
    .trim()
    .toLowerCase()
    .replace(/^(?:what(?:'s| is)|how much is|calculate|calc|compute|evaluate|eval)\s+/i, "")
    .replace(/[?=]+$/, "")
    .trim();
  if (!t) return null;
  t = t
    .replace(/\bplus\b/g, "+")
    .replace(/\bminus\b/g, "-")
    .replace(/\b(?:times|multiplied by|multiply by)\b/g, "*")
    .replace(/\b(?:divided by|divide by|over)\b/g, "/")
    .replace(/\b(?:to the power of|power)\b/g, "^")
    .replace(/\bmod(?:ulo)?\b/g, "%")
    .replace(/\bx\b/g, "*")
    .replace(/,/g, "");
  if (!/^[\d\s+\-*/%^().]+$/.test(t)) return null;
  if (!/\d/.test(t) || !/[+\-*/%^]/.test(t)) return null;
  const value = evaluate(t);
  if (value === null) return null;
  const rounded = Math.round(value * 1e6) / 1e6;
  return { expression: t.replace(/\s+/g, " "), value: rounded };
}

export function parseCopy(text: string): string | null {
  const m = text.trim().match(/^copy\s+(.+?)\s+to\s+(?:the\s+)?clipboard[.!]*$/i);
  return m ? unquote(m[1]) : null;
}

/** "read my clipboard", "what's on my clipboard", "paste clipboard" → true. */
export function isClipboardRead(text: string): boolean {
  return /^(?:read|show|paste|open|check)\s+(?:my\s+|the\s+)?clipboard[?.!]*$|^what(?:'s| is|s)\s+(?:on\s+|in\s+)?(?:my\s+|the\s+)?clipboard[?.!]*$/i.test(
    text.trim(),
  );
}

export function parseRunJs(text: string): string | null {
  const m = text.trim().match(/^(?:run|execute|eval)\s+(?:js|javascript|code)\b[:\s-]*([\s\S]+)$/i);
  return m ? m[1].trim() : null;
}

/** Text → small facial accent, shown for ~5 s after the words appear. */
export function detectMicro(text: string): MicroExpression | null {
  if (/\b(whatever|don't care|dont care|obviously|as if|boring)\b/i.test(text)) return "annoyed";
  if (/\b(interesting|curious|tell me more|go on|really\?|weird)\b/i.test(text)) return "curious";
  if (/\b(please|finally|about time|knew it|told you|i knew)\b/i.test(text)) return "smug";
  if (/\b(heh|funny|laugh|haha|joke|hilarious|lol)\b/i.test(text)) return "amused";
  if (/\?/.test(text)) return "wry";
  return null;
}

/** Text → body gesture, so the skeleton acts out what the words say. */
export function gestureFromText(text: string): GestureKind | null {
  const t = text.replace(/^[\[(][^\])]*[\])]\s*/, "").trim();
  if (/^(hi|hey|hello|yo|morning|good morning|good evening|welcome back|oh,? you're back|there you are|look who)/i.test(t)) return "wave";
  if (/\broll(?:ing)? (?:your |my |the )?eyes?\b/i.test(t) || /^whatever\b/i.test(t)) return "eyeRoll";
  if (/\b(shrug|no idea|who knows|don't ask me)\b/i.test(t)) return "shrug";
  if (/\b(think about it|let me think|hmm+|pondering)\b/i.test(t)) return "chin";
  if (/\b(hair toss|flip(?:ping)? (?:your |my )?hair)\b/i.test(t)) return "hairToss";
  return null;
}

/** Gesture the user explicitly asked for in their message. */
export function gestureRequest(text: string): GestureKind | null {
  if (/\b(wave|say hi|say hello|greet)\b/i.test(text)) return "wave";
  if (/\broll (?:your |the )?eyes?\b/i.test(text)) return "eyeRoll";
  if (/\bshrug\b/i.test(text)) return "shrug";
  if (/\b(toss|flip) (?:your |the )?hair\b/i.test(text)) return "hairToss";
  if (/\b(chin|think about it|pose)\b/i.test(text)) return "chin";
  return null;
}

export function formatNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(4)));
}
