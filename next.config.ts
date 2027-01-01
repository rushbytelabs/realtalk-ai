import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The desktop app runs .next/standalone/server.js inside Electron.
  output: "standalone",
  serverExternalPackages: ["msedge-tts", "ws"],
  experimental: {
    // The dev-only MCP server writes its log into .next, which the dev file watcher picks up
    // and answers with a full page reload, looping the browser tab.
    mcpServer: false,
  },
};

export default nextConfig;
