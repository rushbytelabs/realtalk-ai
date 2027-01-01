import { app } from "electron";
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { log, logsDirectory } from "./log";

const DB_USER = "postgres";
const DB_PASSWORD = "postgres";
const DB_NAME = "app_db";

const SCHEMA_SQL = `
create table if not exists conversations (
  id uuid primary key,
  owner_id text not null,
  title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  pinned boolean not null default false
);
create index if not exists conversations_owner_idx on conversations (owner_id, updated_at);

create table if not exists messages (
  id uuid primary key,
  conversation_id uuid not null references conversations(id) on delete cascade,
  role text not null,
  content text not null,
  status text not null default 'done',
  created_at timestamptz not null default now()
);
create index if not exists messages_conversation_idx on messages (conversation_id, created_at);

create table if not exists memories (
  id uuid primary key,
  owner_id text not null,
  content text not null,
  created_at timestamptz not null default now()
);
create index if not exists memories_owner_idx on memories (owner_id, created_at);

create table if not exists relationships (
  owner_id text primary key,
  affinity integer not null default 0,
  interactions integer not null default 0,
  streak integer not null default 1,
  last_day text not null default '',
  updated_at timestamptz not null default now(),
  since text not null default ''
);
`;

export interface DatabaseHandle {
  url: string;
  port: number;
  stop: () => Promise<void>;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pgBinDir(): string {
  return app.isPackaged
    ? join(process.resourcesPath, "pg", "bin")
    : join(app.getAppPath(), "node_modules", "@embedded-postgres", "windows-x64", "native", "bin");
}

export function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function run(exe: string, args: string[], timeout = 120_000): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(
      exe,
      args,
      { timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const raw = (err as { code?: unknown } | null)?.code;
        const code = !err ? 0 : typeof raw === "number" ? raw : 1;
        resolve({ code, out: `${stdout ?? ""}${stderr ?? ""}` });
      },
    );
  });
}

function pid_alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function read_pid_file(pidFile: string): number {
  try {
    return Number(readFileSync(pidFile, "utf8").split(/\r?\n/)[0]?.trim() ?? "");
  } catch {
    return NaN;
  }
}

/** Stops a postgres left behind by a crashed or force-killed previous run and clears stale locks. */
async function clear_previous_run(bin: string, dataDir: string): Promise<void> {
  const pidFile = join(dataDir, "postmaster.pid");
  if (!existsSync(pidFile)) return;
  const pid = read_pid_file(pidFile);
  if (Number.isInteger(pid) && pid > 0 && pid_alive(pid)) {
    log("db", `stopping orphaned postgres pid ${pid}`);
    await run(join(bin, "pg_ctl.exe"), ["-D", dataDir, "-m", "fast", "-w", "-t", "20", "stop"], 30_000);
    if (pid_alive(pid)) {
      await run(join(bin, "pg_ctl.exe"), ["-D", dataDir, "-m", "immediate", "-w", "-t", "10", "stop"], 20_000);
    }
    if (pid_alive(pid)) {
      try {
        process.kill(pid);
      } catch {
        /* already gone */
      }
    }
    await delay(600);
  }
  const latest = read_pid_file(pidFile);
  if (existsSync(pidFile) && !(Number.isInteger(latest) && latest > 0 && pid_alive(latest))) {
    rmSync(pidFile, { force: true });
  }
}

async function init_cluster(bin: string, dataDir: string): Promise<void> {
  mkdirSync(join(dataDir, ".."), { recursive: true });
  const pwFile = join(tmpdir(), `realtalk-pg-${randomBytes(6).toString("hex")}.txt`);
  writeFileSync(pwFile, `${DB_PASSWORD}\n`, "utf8");
  try {
    const result = await run(
      join(bin, "initdb.exe"),
      ["-D", dataDir, "-U", DB_USER, "--auth=scram-sha-256", `--pwfile=${pwFile}`, "-E", "UTF8", "--locale=C"],
      180_000,
    );
    if (result.code !== 0) {
      throw new Error(`initdb failed (${result.code}): ${result.out.slice(-600)}`);
    }
  } finally {
    rmSync(pwFile, { force: true });
  }
}

async function wait_for_postgres(port: number): Promise<void> {
  const deadline = Date.now() + 45_000;
  let lastError = "no connection attempt made";
  while (Date.now() < deadline) {
    const client = new Client({ connectionString: `postgresql://${DB_USER}:${DB_PASSWORD}@127.0.0.1:${port}/postgres` });
    try {
      await client.connect();
      await client.query("select 1");
      await client.end();
      return;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      await client.end().catch(() => undefined);
      await delay(500);
    }
  }
  throw new Error(`Postgres did not accept connections on port ${port}: ${lastError}`);
}

async function ensure_database(port: number): Promise<string> {
  const admin = new Client({ connectionString: `postgresql://${DB_USER}:${DB_PASSWORD}@127.0.0.1:${port}/postgres` });
  await admin.connect();
  try {
    const existing = await admin.query("select 1 from pg_database where datname = $1", [DB_NAME]);
    if (!existing.rowCount) await admin.query(`create database ${DB_NAME}`);
  } finally {
    await admin.end();
  }
  const url = `postgresql://${DB_USER}:${DB_PASSWORD}@127.0.0.1:${port}/${DB_NAME}`;
  const appDb = new Client({ connectionString: url });
  await appDb.connect();
  try {
    await appDb.query(SCHEMA_SQL);
  } finally {
    await appDb.end();
  }
  return url;
}

/** Boots the private Postgres cluster stored in the app's userData folder. */
export async function startDatabase(): Promise<DatabaseHandle> {
  const bin = pgBinDir();
  const dataDir = join(app.getPath("userData"), "pgdata");
  const postgresExe = join(bin, "postgres.exe");
  const pgCtl = join(bin, "pg_ctl.exe");
  if (!existsSync(postgresExe)) throw new Error(`Postgres binaries missing at ${bin}`);

  await clear_previous_run(bin, dataDir);

  const fresh = !existsSync(join(dataDir, "PG_VERSION"));
  if (fresh) {
    log("db", `creating cluster at ${dataDir}`);
    await init_cluster(bin, dataDir);
  }

  const port = await findFreePort();
  const logFile = join(logsDirectory(), "postgres.log");
  log("db", `starting postgres on 127.0.0.1:${port}`);
  // Spawn postgres hidden (not detached): "pg_ctl start" would hand our stdio pipes to the
  // server and keep execFile waiting, while DETACHED_PROCESS leaves the postmaster without a
  // console, so every backend it forks would pop its own console window. A hidden console
  // (windowsHide) is inherited by all children, so nothing flashes on screen. The server
  // outlives this process if we crash; clear_previous_run() shuts it down cleanly next time.
  const logFd = openSync(logFile, "a");
  try {
    const child = spawn(
      postgresExe,
      ["-D", dataDir, "-p", String(port), "-c", "listen_addresses=127.0.0.1", "-c", "logging_collector=off"],
      { cwd: dataDir, windowsHide: true, stdio: ["ignore", logFd, logFd] },
    );
    child.once("error", (err) => log("db", `postgres spawn error: ${err.message}`));
    child.unref();
    if (child.pid) writeFileSync(join(logsDirectory(), "postgres.pid"), String(child.pid), "utf8");
  } finally {
    closeSync(logFd);
  }

  let url: string;
  try {
    await wait_for_postgres(port);
    url = await ensure_database(port);
  } catch (err) {
    await run(pgCtl, ["-D", dataDir, "-m", "fast", "-w", "-t", "20", "stop"], 30_000);
    throw err;
  }

  let stopped = false;
  const stop = async (): Promise<void> => {
    if (stopped) return;
    stopped = true;
    log("db", "stopping postgres");
    await run(pgCtl, ["-D", dataDir, "-m", "fast", "-w", "-t", "20", "stop"], 30_000);
    await delay(300);
    const pidFile = join(dataDir, "postmaster.pid");
    const pid = read_pid_file(pidFile);
    if (existsSync(pidFile) && Number.isInteger(pid) && pid > 0 && pid_alive(pid)) {
      await run(pgCtl, ["-D", dataDir, "-m", "immediate", "-w", "-t", "10", "stop"], 20_000);
    }
  };

  log("db", "database ready");
  return { url, port, stop };
}
