// A synthetic day of a full server: what does history cost, and what do 50 history clients do to /dedicated?
// Usage: node bench/history.mjs [share of values that change per sample, default 0.1] [market-api folder of another checkout]
import {spawn} from "node:child_process";
import {once} from "node:events";
import {mkdtemp, readdir, rm, stat} from "node:fs/promises";
import {createServer} from "node:http";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {createInterface} from "node:readline";
import {setTimeout as delay} from "node:timers/promises";
import {pathToFileURL} from "node:url";

const share = Number(process.argv[2] ?? .1), root = resolve(process.argv[3] ?? join(import.meta.dirname, ".."));
const siteCount = 408, orderCount = 783, driverCount = 40, samples = 2880, clients = 50, seconds = 8;
const siteIds = Array.from({length: siteCount}, (_, i) => i.toString(16).padStart(32, "0"));
process.env.MOTORTOWN_SERVER_ID = "bench";
const {MarketHistory} = await import(pathToFileURL(join(root, "history.ts")));

const summary = times => {
  times.sort((a, b) => a - b);
  const at = q => times[Math.min(times.length - 1, Math.floor(times.length * q))].toFixed(1);
  return `n=${times.length} median=${at(.5)} ms p99=${at(.99)} ms max=${at(1)} ms`;
};
const temp = await mkdtemp(join(tmpdir(), "market-bench-"));
const database = join(temp, "history.sqlite");
const store = new MarketHistory(database);
const now = Math.floor(Date.now() / 1000);
const stock = siteIds.map(() => ({In: {}, Out: {}, progress: [0, 0]})), quantity = Array(orderCount).fill(0);
const changes = () => Math.random() < share;
const ticks = [];
const cpu = process.cpuUsage;
let writerCpu = 0;
for (let n = 0; n < samples; n++) {
  const at = now - (samples - n) * 30;
  // One site or order in ten (by default) has something new in a sample.
  for (const site of stock) if (n === 0 || changes()) {
    for (let k = 0; k < 8; k++) {
      site.In["InputCargo_" + k] = Math.floor(Math.random() * 500);
      site.Out["OutputCargo_" + k] = Math.floor(Math.random() * 500);
    }
    site.progress = [Math.random(), Math.random()];
  }
  for (let i = 0; i < orderCount; i++) if (n === 0 || changes()) quantity[i] = Math.floor(Math.random() * 9);
  const frame = {
    State: "ok", timestamp: at * 1000, ProductionObservedAt: at, PointCount: siteCount, OrderCount: orderCount,
    Points: Object.fromEntries(siteIds.map((id, i) => [id, {In: stock[i].In, Out: stock[i].Out,
      Entity: {configs: [], statuses: stock[i].progress.map((progress, slot) => ({slot, progress, speed: 1, flags: 0}))}}])),
    Orders: quantity.map((Qty, i) => ({ID: i, From: siteIds[i % siteCount], To: siteIds[(i * 3) % siteCount],
      Key: "Cargo", Qty, Contract: {available: 1, total: 9, basePayment: 1000 + i}})),
  };
  const fleet = {observedAt: at, coverage: "all", drivers: Array.from({length: driverCount}, (_, i) => ({id: "player:" + i, kind: "player",
    name: "P", x: n * 100 + i, y: n, heading: n % 360, speedKmh: Math.random() * 90, cargo: [{key: "Flour", qty: 3}],
    days: [{ago: 0, income: n * 10, cost: n, delivered: n >> 4, passengers: 0}]}))};
  const start = performance.now(), before = cpu();
  store.recordMarket(frame);
  store.recordDrivers(fleet);
  store.prune();
  ticks.push(performance.now() - start);
  const used = cpu(before);
  writerCpu += used.user + used.system;
}
console.log("writer CPU per tick:", (writerCpu / samples / 1000).toFixed(1), "ms");
let size = 0;
for (const file of await readdir(temp)) size += (await stat(join(temp, file))).size;
console.log(`share ${share}: writer per tick:`, summary(ticks), "| files after a day:", (size / 1e6).toFixed(0), "MB");
for (const [kind, id] of [["overview", "server"], ["poi", siteIds[0]], ["order", "5"], ["driver", "player:5"], ["poi", "invented"]]) {
  const times = [];
  let bytes;
  const before = cpu();
  for (let i = 0; i < 7; i++) {
    const start = performance.now();
    bytes = JSON.stringify(store.read(kind, id, 86400)).length;
    times.push(performance.now() - start);
  }
  const {user, system} = cpu(before);
  console.log(`24 h read ${kind} ${id.slice(-8)}: ${summary(times)} CPU=${((user + system) / 7000).toFixed(1)} ms | ${(bytes / 1000).toFixed(0)} kB`);
}
store.close();

const sites = Object.fromEntries(siteIds.map((guid, i) => [guid, {guid, name: "Site " + i, location: `X=${i} Y=${i}`,
  OutputInventory: Object.fromEntries(Array.from({length: 8}, (_, k) => [k, {cargo: {cargo_key: "Cargo_" + k}, amount: k, max_amount: 500}]))}]));
const upstream = createServer((req, res) => res.end(JSON.stringify({succeeded: true, data: req.url === "/delivery/sites" ? sites : {}})));
upstream.listen(0, "127.0.0.1");
await once(upstream, "listening");
const child = spawn(process.execPath, [join(root, "server.ts")], {
  env: {PATH: process.env.PATH, MARKET_PORT: "0", MOTORTOWN_SERVER_ID: "bench", MOTORTOWN_API_KEY: "bench",
    MOTORTOWN_API_URL: "http://127.0.0.1:" + upstream.address().port, MOTORTOWN_HISTORY_DB: database},
  stdio: ["ignore", "pipe", "ignore"],
});
const [line] = await once(createInterface({input: child.stdout}), "line");
const base = `http://127.0.0.1:${/(\d+)$/.exec(line)[1]}/api/market/`;
async function timed(path) {
  const start = performance.now();
  const response = await fetch(base + path);
  await response.arrayBuffer();
  return performance.now() - start;
}
async function probe(running) {
  const times = [];
  do { times.push(await timed("dedicated")); await delay(10); } while (running());
  return summary(times);
}
await timed("dedicated");
let end = Date.now() + 2000;
console.log("/dedicated idle:", await probe(() => Date.now() < end));
const oneDay = id => `history?kind=poi&id=${id}&seconds=86400`;
for (const [name, path] of [
  ["one chart", () => oneDay(siteIds[1])],
  ["invented ids", (c, n) => oneDay(`x${c}-${n}`)],
  ["different charts", (c, n) => oneDay(siteIds[(c * 31 + n + 2) % siteCount])],
]) {
  end = Date.now() + seconds * 1000;
  let answers = 0;
  const load = Array.from({length: clients}, async (_, c) => {
    for (let n = 0; Date.now() < end; n++) { await timed(path(c, n)); answers++; }
  });
  await delay(50);
  console.log(`/dedicated with ${clients} clients on ${name}:`, await probe(() => Date.now() < end), "| history answers:", answers);
  await Promise.all(load);
}
child.kill();
await once(child, "exit");
upstream.closeAllConnections();
upstream.close();
await rm(temp, {recursive: true, force: true});
