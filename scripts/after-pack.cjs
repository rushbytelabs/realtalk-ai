// Electron-builder afterPack hook: copies the Next standalone server (including its
// root-level node_modules, which electron-builder's extraResources filter always skips)
// into resources/app-server.
const { cpSync, existsSync, mkdirSync, rmSync } = require("node:fs");
const path = require("node:path");

/** @param {import('electron-builder').AfterPackContext} context */
module.exports = async function afterPack(context) {
  const projectDir = context.packager.projectDir;
  const source = path.join(projectDir, ".next", "standalone");
  const target = path.join(context.appOutDir, "resources", "app-server");

  if (!existsSync(path.join(source, "server.js"))) {
    throw new Error(`Missing ${path.join(source, "server.js")} — run "npm run build:server" before packaging.`);
  }

  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  cpSync(source, target, {
    recursive: true,
    // Next's standalone output uses junctions for serverExternalPackages; dereference them so
    // the packaged copy contains real files instead of links into the build machine.
    dereference: true,
    filter: (src) => {
      const relative = path.relative(source, src).replace(/\\/g, "/");
      return !/^\.env(\.|$)/.test(relative);
    },
  });

  console.log(`  • copied Next standalone server -> ${target}`);
};
