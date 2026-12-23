import { defineConfig } from "vite";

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
      },
      "/jeju.json": "http://127.0.0.1:33341",
    },
  },
  build: { outDir: "../web", emptyOutDir: true, assetsInlineLimit: 10000 },
});
