/*
 * Serves a built frontend with a made-up Market server, for looking at the UI from other devices.
 * It needs no game server and no credentials.
 *
 *   node scripts/market-demo.ts [port] [host] [directory]
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { demoReply, type RoadPoint } from "../frontend/src/market/demo.ts";

const [port = "5181", host = "127.0.0.1", directory = "dist/companion-web"] = process.argv.slice(2);
const root = resolve(directory);
const map = new URL("../internal/routing/maps/jeju.json", import.meta.url);
const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };
const loadRoads = async () => JSON.parse(await readFile(map, "utf8")).nodes as RoadPoint[];

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method !== "GET" && req.method !== "HEAD") return void res.writeHead(405, { Allow: "GET" }).end();
    if (url.pathname === "/" && !url.search) return void res.writeHead(302, { Location: "/?market&dedicated" }).end();
    if (url.pathname.startsWith("/api/market/")) {
      const reply = await demoReply(url.pathname.slice("/api/market/".length) + url.search, loadRoads);
      if (!reply) return void res.writeHead(404).end();
      res.setHeader("X-Market-Server-Id", "demo-jeju");
      res.setHeader("Content-Type", "application/json");
      return void res.end(JSON.stringify(reply));
    }
    const file = url.pathname === "/jeju.json" ? map : resolve(join(root, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname)));
    if (typeof file === "string" && !file.startsWith(root + sep)) return void res.writeHead(404).end();
    const body = await readFile(file);
    res.setHeader("Content-Type", types[extname(typeof file === "string" ? file : file.pathname)] ?? "application/octet-stream");
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(Number(port), host, () => console.log(`Market demo on http://${host}:${port}/?market&dedicated`));
