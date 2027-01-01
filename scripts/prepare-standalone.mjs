// Copies the static assets Next does not trace into the standalone output, so the
// packaged Electron app can run .next/standalone/server.js without the project tree.
import { cpSync, existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const standalone = join(root, ".next", "standalone");

if (!existsSync(join(standalone, "server.js"))) {
  console.error("Missing .next/standalone/server.js — run `next build` with output: 'standalone' first.");
  process.exit(1);
}

function copy_dir(from, to) {
  if (!existsSync(from)) {
    console.error(`Missing source folder: ${from}`);
    process.exit(1);
  }
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true });
  console.log(`copied ${from} -> ${to}`);
}

copy_dir(join(root, "public"), join(standalone, "public"));
copy_dir(join(root, ".next", "static"), join(standalone, ".next", "static"));

// Next copies the project's env files into standalone; the desktop app injects its own
// environment (private database URL, desktop flags), so none of these belong in the package.
for (const name of readdirSync(standalone)) {
  if (/^\.env(\.|$)/.test(name)) {
    rmSync(join(standalone, name), { force: true });
    console.log(`removed ${name}`);
  }
}

console.log(`standalone server ready at ${standalone}`);
