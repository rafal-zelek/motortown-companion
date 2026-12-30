import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {mkdtemp, rm} from "node:fs/promises";
import {createServer} from "node:http";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createInterface} from "node:readline";
import {test} from "node:test";
import {setTimeout as delay} from "node:timers/promises";
import {fileURLToPath} from "node:url";

test("any number of parallel readers cost one upstream request, also when it fails", {timeout: 30000}, async t => {
  const temp = await mkdtemp(join(tmpdir(), "market-shared-"));
  let calls = {}, online = true;
  const company = "A".repeat(32);
  const upstream = createServer(async (req, res) => {
    calls[req.url] = (calls[req.url] ?? 0) + 1;
    await delay(150);
    const now = Math.floor(Date.now() / 1000);
    if (!online) return res.writeHead(503).end();
    res.end(JSON.stringify({
      "/delivery/sites": {succeeded: true, data: {a: {guid: "a", name: "A", location: "X=1 Y=2"}}},
      "/town/list": {succeeded: true, data: {towns: [{name: "Town"}]}},
      "/company/list": {succeeded: true, data: {companies: [{guid: company, name: "C", owner: "O", vehicles: [{vehicle_id: "5"}]}]}},
      "/cargo/drivers": {observedAt: now, drivers: [{id: `ai:${company}:5`, kind: "ai", name: "T", x: 1, y: 2}]},
      "/cargo/production": {source: "dedicated-entity", observedAt: now, sites: {}},
      "/cargo/shipping": {observedAt: now, orders: {}, receipts: [], companies: {}, companyCount: 0},
    }[req.url] ?? {}));
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const origin = "http://127.0.0.1:" + upstream.address().port;
  const child = spawn(process.execPath, ["server.ts"], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    env: {PATH: process.env.PATH, MARKET_PORT: "0", MOTORTOWN_API_KEY: "key", MOTORTOWN_API_URL: origin,
      MOTORTOWN_PRODUCTION_URL: origin + "/cargo/production", MOTORTOWN_HISTORY_DB: join(temp, "history.sqlite")},
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(async () => {
    const exited = once(child, "exit");
    child.kill();
    await exited;
    upstream.closeAllConnections();
    upstream.close();
    await rm(temp, {recursive: true, force: true});
  });
  const [line] = await once(createInterface({input: child.stdout}), "line");
  const base = `http://127.0.0.1:${/(\d+)$/.exec(line)[1]}/api/market/`;
  // Two rounds of 50 parallel requests: the second one finds the result of the first.
  async function flood(route) {
    calls = {};
    const statuses = new Set();
    for (let round = 0; round < 2; round++) {
      for (const response of await Promise.all(Array.from({length: 50}, () => fetch(base + route)))) {
        statuses.add(response.status);
        await response.arrayBuffer();
      }
    }
    return {statuses: [...statuses], calls};
  }
  await flood("dedicated");
  await flood("drivers"); // The collector's first samples are over.
  const sources = {
    dedicated: ["/cargo/production", "/cargo/shipping", "/delivery/sites"],
    drivers: ["/cargo/drivers", "/company/list"],
    regions: ["/town/list"],
    "history?kind=poi&id=a": [], "history?kind=poi&id=unknown": [], status: [],
  };
  await delay(5200);
  for (const [route, expected] of Object.entries(sources)) {
    const result = await flood(route);
    assert.deepEqual(result.statuses, [200], route);
    assert.deepEqual(result.calls, Object.fromEntries(expected.map(url => [url, 1])), route);
  }
  online = false;
  await delay(5200);
  for (const [route, status, asked] of [["dedicated", 502, "/delivery/sites"], ["drivers", 503, "/player/list"]]) {
    const result = await flood(route);
    assert.deepEqual(result.statuses, [status], route);
    assert.ok(asked in result.calls);
    assert.deepEqual([...new Set(Object.values(result.calls))], [1], route);
  }
});
