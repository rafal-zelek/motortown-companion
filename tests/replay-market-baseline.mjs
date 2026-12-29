import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile, copyFile, symlink } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const paths = process.argv.slice(2);
if (paths.length !== 2 || !["vite", "vite-main", "service"].includes(paths[0])) {
  throw Error("Usage: node tests/replay-market-baseline.mjs vite|vite-main|service PRODUCT_CHECKOUT");
}
const [runtime, root] = [paths[0], resolve(paths[1])];
const fixture = JSON.parse(await readFile(new URL("./fixtures/market-baseline.json", import.meta.url)));
const scratch = await mkdtemp(join(tmpdir(), "mt-baseline-"));
const graph = JSON.parse(await readFile(join(root, "frontend/src/market/cargoChain.json")));
assert.ok(graph.edges.some(edge => JSON.stringify(edge) === JSON.stringify(fixture.static.graphEdge)));
assert.equal(fixture.static.observedOrders, null);

async function upstream(sources, authenticated) {
  const server = createServer((req, res) => {
    const data = sources[req.url];
    const expectedKey = authenticated ? "fixture" : undefined;
    if (req.headers["x-api-key"] !== expectedKey) {
      res.writeHead(403).end();
    } else if (data) {
      const body = Object.hasOwn(data, "observedAt") ? {...data, observedAt: Math.floor(Date.now()/1000)} : data;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(body));
    } else {
      res.writeHead(404).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {server, origin: "http://127.0.0.1:" + server.address().port};
}

async function start(official, cargo) {
  // Obtain an ephemeral port from the child. No production service or database is contacted.
  const env = {
    PATH: process.env.PATH, HOME: scratch, NO_COLOR: "1",
    MOTORTOWN_API_URL: official, MOTORTOWN_API_KEY: "fixture",
    MOTORTOWN_SERVER_ID: "baseline", MOTORTOWN_HISTORY_DB: ":memory:",
    MOTORTOWN_PRODUCTION_URL: cargo + "/cargo/production", MARKET_PORT: "0",
  };
  const entry = runtime === "service" ? join(root, "market-api/server.ts") : join(scratch, "start.mjs");
  const child = spawn(process.execPath, [entry], {env, cwd: scratch, stdio: ["ignore", "pipe", "pipe"]});
  let output = "";
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.on("data", chunk => { output += chunk; });
  const done = once(child, "exit");
  try {
    for (let i = 0; i < 200; i++) {
      const port = /(?:Market API listening on port|Fixture port) (\d+)/.exec(output)?.[1];
      if (port) return {child, done, api: "http://127.0.0.1:" + port + "/api/market/"};
      if (child.exitCode !== null) break;
      await delay(50);
    }
    throw Error("Market did not start: " + output);
  } catch (error) {
    child.kill();
    await done;
    throw error;
  }
}

async function replay(enabled) {
  const game = await upstream(fixture.official, true);
  const cargo = await upstream(enabled ? fixture.cargo : {}, false);
  let process;
  try {
    process = await start(game.origin, cargo.origin);
    async function read(path) {
      const res = await fetch(process.api + path, {signal: AbortSignal.timeout(10000)});
      assert.equal(res.status, 200, path);
      return res.json();
    }
    const market = await read("dedicated");
    assert.equal(market.State, "ok");
    assert.equal(market.PointCount, 3);
    assert.equal(market.OrderCount, 1);
    const [order] = market.Orders;
    assert.equal(order.Key, "Cargo type · Pallet");
    assert.equal(order.Contract.available, 7);
    assert.equal(order.CargoKey, enabled ? "CornPallet" : undefined);
    const site = market.Points[order.To];
    assert.equal(site.Name, "Santa's Cabin");
    assert.equal(site.In.ToyBoxes, 0);
    assert.deepEqual(site.Entity, enabled ? Object.values(fixture.cargo["/cargo/production"].sites)[0] : undefined);
    assert.equal(market.Orders.some(o => o.CargoKey === "ToyBoxes"), false);
    assert.deepEqual(await read("regions"), []);
    const fleet = await read("drivers");
    assert.equal(fleet.coverage, enabled ? "all" : "players");
    assert.deepEqual(fleet.drivers.filter(d => d.kind === "player").map(d => d.name), ["Player C"]);
    const ai = fleet.drivers.filter(d => d.kind === "ai");
    if (enabled && runtime === "vite-main") {
      // The reference release discarded scoped IDs and matched the unscoped ID to the last roster row.
      assert.deepEqual(ai.map(d => [d.id, d.name]), [["ai:24", "Company B"]]);
    } else {
      assert.deepEqual(ai.map(d => d.vehicle).sort(), enabled ? ["FL1", "Liliput"] : []);
    }
    if (enabled && runtime !== "vite-main") {
      const truck = ai.find(d => d.vehicle === "FL1");
      assert.equal(truck.id, fixture.historyGap.id);
      const old = truck.days.find(d => d.ago === 2);
      assert.deepEqual([old.income - old.cost, old.delivered], [2883, 4]);
    }
    console.log("PASS", enabled ? "dedicated exporter + official" : "official only");
  } finally {
    if (process) {
      process.child.kill();
      await process.done;
    }
    for (const {server} of [game, cargo]) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }
}

try {
  if (runtime !== "service") {
    // Limit Vite caches, the listener and every upstream to the temporary fixture environment.
    for (const name of ["market-dedicated.ts", "market-drivers.ts", "market-history.ts"]) {
      await copyFile(join(root, "frontend", name), join(scratch, name));
    }
    await symlink(join(root, "frontend/node_modules"), join(scratch, "node_modules"));
    await writeFile(join(scratch, "vite.config.mts"), `import {dedicatedFeed} from "./market-dedicated"; export default {plugins: [dedicatedFeed()], cacheDir: ".cache"};`);
    await writeFile(join(scratch, "start.mjs"), `
      import {createServer} from "vite";
      const server = await createServer({configLoader:"runner", server:{host:"127.0.0.1", port:0, hmr:false}});
      await server.listen();
      console.log("Fixture port", server.httpServer.address().port);
    `);
  }
  await replay(false);
  await replay(true);

  // Simulate two exporter observations with two missing collection ticks between them.
  const historyPath = runtime !== "service" ? "frontend/market-history.ts" : "market-api/history.ts";
  const {MarketHistory} = await import(pathToFileURL(join(root, historyPath)));
  const history = new MarketHistory(":memory:");
  try {
    const frame = fixture.cargo["/cargo/drivers"], gap = fixture.historyGap;
    for (const [at] of gap.points) history.recordDrivers({...frame, observedAt: at});
    const result = history.read("driver", gap.id, 180, gap.points.at(-1)[0]);
    const profit = result.series.find(s => s.key === gap.key);
    if (runtime === "vite-main") assert.equal(profit, undefined);
    else assert.deepEqual(profit.points, gap.points);
    assert.equal(result.intervalSeconds, gap.intervalSeconds);
  } finally {
    history.close();
  }
  console.log(runtime === "vite-main" ? "PASS recorded main limitations" : "PASS FL1 profit history with two missing observations");
} finally {
  await rm(scratch, {recursive: true, force: true});
}
