import { app } from "electron";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

let logDir: string | null = null;

function stamp(): string {
  const d = new Date();
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/** Writes to the console and to %APPDATA%/RealTalk AI/logs/desktop.log (one file per day). */
export function log(scope: string, message: string): void {
  const line = `[${stamp()}] [${scope}] ${message}`;
  console.log(line);
  try {
    if (!logDir) {
      logDir = join(app.getPath("userData"), "logs");
      mkdirSync(logDir, { recursive: true });
    }
    const day = new Date().toISOString().slice(0, 10);
    appendFileSync(join(logDir, `desktop-${day}.log`), `${line}\n`, "utf8");
  } catch {
    /* logging must never take the app down */
  }
}

export function logsDirectory(): string {
  if (!logDir) {
    logDir = join(app.getPath("userData"), "logs");
    mkdirSync(logDir, { recursive: true });
  }
  return logDir;
}
