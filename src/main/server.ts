import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export interface AppServer {
  url: string;
  stop: () => void;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Runs Next's standalone server.js with Electron's bundled Node (ELECTRON_RUN_AS_NODE=1)
 * and resolves once /api/health answers 200.
 */
export async function startAppServer(options: {
  serverDir: string;
  port: number;
  env: Record<string, string>;
  log: (line: string) => void;
}): Promise<AppServer> {
  const entry = join(options.serverDir, "server.js");
  if (!existsSync(entry)) throw new Error(`App server entry not found: ${entry}`);

  const recent: string[] = [];
  const remember = (line: string): void => {
    recent.push(line);
    if (recent.length > 40) recent.shift();
  };

  const child: ChildProcess = spawn(process.execPath, [entry], {
    cwd: options.serverDir,
    windowsHide: true,
    env: {
      ...process.env,
      ...options.env,
      NODE_ENV: "production",
      PORT: String(options.port),
      HOSTNAME: "127.0.0.1",
      ELECTRON_RUN_AS_NODE: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const state: { exited: { code: number | null; signal: NodeJS.Signals | null } | null } = { exited: null };
  child.stdout?.on("data", (chunk: Buffer) => {
    const line = chunk.toString().trimEnd();
    if (line) {
      remember(line);
      options.log(line);
    }
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    const line = chunk.toString().trimEnd();
    if (line) {
      remember(line);
      options.log(`[stderr] ${line}`);
    }
  });
  child.once("exit", (code, signal) => {
    state.exited = { code, signal };
    options.log(`server exited code=${String(code)} signal=${String(signal)}`);
  });
  child.once("error", (err) => {
    remember(`spawn error: ${err.message}`);
  });

  const healthUrl = `http://127.0.0.1:${options.port}/api/health`;
  const deadline = Date.now() + 90_000;
  let lastError = "server did not answer /api/health yet";
  while (Date.now() < deadline) {
    if (state.exited) {
      throw new Error(
        `App server exited early (code ${String(state.exited.code)}):\n${recent.slice(-12).join("\n")}`,
      );
    }
    try {
      const res = await fetch(healthUrl, { signal: AbortSignal.timeout(2500) });
      if (res.ok) {
        const body = (await res.json().catch(() => null)) as { ok?: boolean } | null;
        if (body?.ok) {
          const url = `http://127.0.0.1:${options.port}`;
          options.log(`app server ready at ${url}`);
          let stopped = false;
          return {
            url,
            stop: () => {
              if (stopped) return;
              stopped = true;
              try {
                child.kill();
              } catch {
                /* already gone */
              }
            },
          };
        }
      }
      lastError = `/api/health returned ${res.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await delay(400);
  }

  try {
    child.kill();
  } catch {
    /* ignore */
  }
  throw new Error(`App server never became healthy (${lastError}):\n${recent.slice(-12).join("\n")}`);
}
