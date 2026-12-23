import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
import vue from "@vitejs/plugin-vue";
export default defineConfig({
  cacheDir: "node_modules/.vite-companion",
  plugins: [vue()],
  server: {
    port: 5180,
    host: "127.0.0.1",
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:33341",
        ws: true,
        configure(proxy) {
          function authorize(req: import("node:http").ClientRequest) {
            const key = readFileSync("../dist/dev.log", "utf8").match(
              /127\.0\.0\.1:33341\/#([A-Za-z0-9]+)/,
            )?.[1];
            req.setHeader("Cookie", "mtc=" + key);
          }
          proxy.on("proxyReq", authorize);
          proxy.on("proxyReqWs", authorize);
        },
      },
    },
  },
  build: { outDir: "../web", emptyOutDir: true, assetsInlineLimit: 10000 },
});
