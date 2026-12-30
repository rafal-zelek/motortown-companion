import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vite";

import vue from "@vitejs/plugin-vue";
export default defineConfig({
  cacheDir: "node_modules/.vite-companion",
  plugins: [
    vue(),
    {
      name: "market-snapshot",
      apply: "serve",
      configureServer(server) {
        if (process.env.MARKET_PROXY_TARGET) {
          server.middlewares.use(async (req, res, next) => {
            if (req.method === "GET" && req.url === "/") {
              res.writeHead(302, {Location: "/?market&dedicated"}).end();
            } else if (req.method === "GET" && req.url === "/jeju.json") {
              try {
                const map = await readFile(new URL("../internal/routing/maps/jeju.json", import.meta.url));
                res.setHeader("Content-Type", "application/json");
                res.end(map);
              } catch {
                res.writeHead(500).end();
              }
            } else {
              next();
            }
          });
        }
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
      "/api/market/": process.env.MARKET_PROXY_TARGET || "http://127.0.0.1:33342",
      // Companion accepts only its own Host. Launcher routes have their own listener.
      "^/api/(settings|market-profiles|integration|mods)(/|$|\\?)": {
        target: "http://127.0.0.1:33343",
        changeOrigin: true,
      },
      "/api": {
        target: "http://127.0.0.1:33341",
        changeOrigin: true,
        ws: true,
        rewriteWsOrigin: true,
      },
      "/jeju.json": { target: "http://127.0.0.1:33341", changeOrigin: true },
    },
  },
  build: { outDir: "../web", emptyOutDir: true, assetsInlineLimit: 10000 },
});
