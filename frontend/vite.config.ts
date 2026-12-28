import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vite";

import { dedicatedFeed } from "./market-dedicated";
import vue from "@vitejs/plugin-vue";
export default defineConfig({
  cacheDir: "node_modules/.vite-companion",
  plugins: [
    vue(),
    dedicatedFeed(),
    {
      name: "market-snapshot",
      apply: "serve",
      configureServer(server) {
        const file = join(
          homedir(),
          "Library",
          "Application Support",
          "MotorTownCompanion",
          "market",
          "snapshot.json",
        );
        server.middlewares.use("/market-snapshot.json", async (req, res) => {
          res.setHeader("Cache-Control", "no-store");
          res.setHeader("Content-Type", "application/json");
          if (req.method !== "GET") {
            res.writeHead(405).end();
            return;
          }
          try {
            res.end(await readFile(file));
          } catch {
            res.writeHead(404).end("{}");
          }
        });
      },
    },
  ],
  server: {
    port: 5180,
    host: "127.0.0.1",
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:33341",
        ws: true,
      },
      "/jeju.json": "http://127.0.0.1:33341",
    },
  },
  build: { outDir: "../web", emptyOutDir: true, assetsInlineLimit: 10000 },
});
