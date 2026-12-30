import { readFile } from "node:fs/promises";
import { defineConfig } from "vite";

import vue from "@vitejs/plugin-vue";
export default defineConfig({
  cacheDir: "node_modules/.vite-companion",
  plugins: [
    vue(),
    {
      name: "market-proxy",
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
      "^/api/(settings|market-profiles)(/|$|\\?)": {
        target: "http://127.0.0.1:33343",
        changeOrigin: true,
      },
      "/mods/": { target: "http://127.0.0.1:33343", changeOrigin: true },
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
