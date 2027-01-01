import { app, BrowserWindow, desktopCapturer, ipcMain, session, shell, type WebContents } from "electron";
import { join } from "node:path";
import icon from "../../resources/icon.png?asset";
import { findFreePort, startDatabase, type DatabaseHandle } from "./database";
import { log } from "./log";
import { startAppServer, type AppServer } from "./server";
import type { DesktopBootStatus } from "../preload/api";

app.setName("RealTalk AI");
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

const devRendererUrl = process.env.ELECTRON_RENDERER_URL;
const externalAppUrl = process.env.REALTALK_APP_URL;
const allowedOrigins = new Set<string>();
const allowedPermissions = new Set([
  "media",
  "clipboard-read",
  "clipboard-sanitized-write",
  "notifications",
  "fullscreen",
  "pointerLock",
]);

let mainWindow: BrowserWindow | null = null;
let database: DatabaseHandle | null = null;
let server: AppServer | null = null;
let appOrigin: string | null = null;
let currentStatus: DesktopBootStatus = { state: "starting", message: "Waking Ava…" };
let booting: Promise<void> | null = null;
let shuttingDown = false;

function push_status(status: DesktopBootStatus): void {
  currentStatus = status;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("desktop:status", status);
  }
}

function origin_of(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function permission_allowed(url: string, permission: string): boolean {
  if (!allowedPermissions.has(permission)) return false;
  const origin = origin_of(url);
  return origin !== null && allowedOrigins.has(origin);
}

function configure_session(): void {
  const ses = session.defaultSession;

  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    const ok = permission_allowed(webContents.getURL(), permission);
    if (!ok) log("permission", `denied ${permission} for ${webContents.getURL()}`);
    callback(ok);
  });

  ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    return permission_allowed(requestingOrigin, permission);
  });

  // Ava's "screen" vision grab asks for one display frame; hand it the primary screen.
  ses.setDisplayMediaRequestHandler((request, callback) => {
    const origin = origin_of(request.securityOrigin ?? "");
    if (!origin || !allowedOrigins.has(origin)) {
      callback({});
      return;
    }
    void desktopCapturer
      .getSources({ types: ["screen"], thumbnailSize: { width: 1, height: 1 } })
      .then((sources) => {
        if (sources.length && request.videoRequested !== false) callback({ video: sources[0] });
        else callback({});
      })
      .catch(() => callback({}));
  });
}

function is_app_url(url: string): boolean {
  const origin = origin_of(url);
  return origin !== null && allowedOrigins.has(origin);
}

function handle_external(url: string): void {
  if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url)) void shell.openExternal(url);
}

function configure_web_contents(contents: WebContents): void {
  contents.setWindowOpenHandler(({ url }) => {
    if (!is_app_url(url)) handle_external(url);
    return { action: "deny" };
  });

  contents.on("will-navigate", (event, url) => {
    if (is_app_url(url)) return;
    event.preventDefault();
    handle_external(url);
  });

  contents.on("did-fail-load", (_event, code, description, validatedUrl, isMainFrame) => {
    if (!isMainFrame) return;
    log("window", `load failed ${code} ${description} ${validatedUrl}`);
    if (currentStatus.state !== "starting") {
      push_status({ state: "error", message: `Could not load the app (${description || code}).` });
    }
  });

  contents.on("render-process-gone", (_event, details) => {
    log("window", `renderer gone: ${details.reason}`);
    if (!shuttingDown) push_status({ state: "error", message: "The window crashed. Use Try again." });
  });
}

function create_window(): void {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: "#05060c",
    title: "RealTalk AI",
    icon,
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  mainWindow = win;

  win.once("ready-to-show", () => win.show());
  win.on("closed", () => {
    mainWindow = null;
  });
  configure_web_contents(win.webContents);

  if (devRendererUrl) {
    allowedOrigins.add(origin_of(devRendererUrl) ?? "http://localhost:5173");
    void win.loadURL(devRendererUrl);
  } else {
    void win.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

function server_directory(): string {
  return app.isPackaged ? join(process.resourcesPath, "app-server") : join(app.getAppPath(), ".next", "standalone");
}

async function boot(): Promise<void> {
  try {
    push_status({ state: "starting", message: "Waking the database…" });
    database = await startDatabase();

    let url: string;
    if (externalAppUrl) {
      push_status({ state: "starting", message: "Connecting to the dev server…" });
      url = externalAppUrl;
    } else {
      push_status({ state: "starting", message: "Starting the app server…" });
      const port = await findFreePort();
      server = await startAppServer({
        serverDir: server_directory(),
        port,
        env: {
          DATABASE_URL: database.url,
          REALTALK_DESKTOP: "1",
          NEXT_TELEMETRY_DISABLED: "1",
        },
        log: (line) => log("server", line),
      });
      url = server.url;
    }

    const origin = origin_of(url);
    if (!origin) throw new Error(`Invalid app URL: ${url}`);
    appOrigin = origin;
    allowedOrigins.add(origin);
    push_status({ state: "ready", message: "Ready" });

    const win = mainWindow;
    if (!win || win.isDestroyed()) return;
    log("window", `loading ${url}`);
    await win.loadURL(url);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log("boot", `failed: ${message}`);
    push_status({ state: "error", message: describe_error(message) });
    await stop_services();
  }
}

function describe_error(message: string): string {
  if (/ECONNREFUSED|dev server/i.test(message)) return "The dev server is not reachable. Start it, then press Try again.";
  if (/Postgres|postgres|initdb|pg_ctl/i.test(message)) return "The local database could not start. Press Try again.";
  if (/App server/i.test(message)) return "The app server failed to start. Press Try again.";
  return "Ava could not start. Press Try again.";
}

async function stop_services(): Promise<void> {
  if (server) {
    server.stop();
    server = null;
  }
  if (database) {
    const db = database;
    database = null;
    await db.stop().catch((err) => log("db", `stop failed: ${String(err)}`));
  }
}

function register_ipc(): void {
  ipcMain.handle("desktop:get-status", () => currentStatus);
  ipcMain.handle("desktop:retry", async () => {
    if (booting) return;
    await stop_services();
    booting = boot().finally(() => {
      booting = null;
    });
    await booting;
  });
}

function stop_all_and_quit(): void {
  void (async () => {
    await Promise.race([
      stop_services(),
      new Promise((resolve) => setTimeout(resolve, 25_000)),
    ]);
    log("app", "quitting");
    app.exit(0);
  })();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    // Keep the app's own 127.0.0.1 origin reachable even before the first boot finishes.
    allowedOrigins.add("http://127.0.0.1");
    configure_session();
    register_ipc();
    create_window();
    booting = boot().finally(() => {
      booting = null;
    });
    void booting;
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      create_window();
      if (currentStatus.state === "ready" && appOrigin && mainWindow) {
        const origin = appOrigin;
        void mainWindow.loadURL(origin);
      }
    }
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", (event) => {
    if (shuttingDown) return;
    shuttingDown = true;
    event.preventDefault();
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
    stop_all_and_quit();
  });
}
