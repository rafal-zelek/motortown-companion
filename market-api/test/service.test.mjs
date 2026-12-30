import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {mkdtemp, readFile, rm} from "node:fs/promises";
import {createServer} from "node:http";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createInterface} from "node:readline";
import {DatabaseSync} from "node:sqlite";
import {test} from "node:test";
import {setTimeout as delay} from "node:timers/promises";
import {fileURLToPath} from "node:url";

const versions = JSON.parse(await readFile(new URL("../../release/versions.json", import.meta.url)));
const key = "test-only-dummy-key";
const operatorId = "fixture-server";
const companyIds = ["A".repeat(32), "B".repeat(32)];
const vehicleId = "9223372036854775806";
const vehicleKeys = companyIds.map(id => 'ai:' + id + ':' + vehicleId);

test("legacy endpoints, independent collection, same-id fleets, restart and Cargo outage", {timeout: 20000}, async t => {
  const temp = await mkdtemp(join(tmpdir(), "market-api-"));
  t.after(() => rm(temp, {recursive: true, force:true}));
  const database = join(temp, "history.sqlite");
  let cargoEnabled = true, officialOK = true;
  let onPending;
  const cargoHeaders = [], officialHeaders = [];
  const capturedAt = Math.floor(Date.now() / 1000) - 10;
  const upstream = createServer((req, res) => {
    const cargo = req.url.startsWith("/cargo/");
    (cargo ? cargoHeaders : officialHeaders).push(req.headers["x-api-key"]);
    if (onPending && req.url === "/delivery/sites") {
      onPending(res);
      return;
    }
    if (cargo ? !cargoEnabled : !officialOK) {
      res.writeHead(503).end(key); // an upstream error must stay private
      return;
    }
    const replies = {
      "/delivery/sites": {succeeded:true, data:{origin:{guid:"A", name:"Origin", location:"X=10 Y=20",
        OutputInventory:{flour:{cargo:{cargo_key:"Flour", payment_per1km:8}, amount:3,max_amount:10}},
        Deliveries:{one:{id:1,sender_point:"A",receiver_point:"B",num_cargos:"1/2",cargo_type:"Pallet",base_payment:12}}}}},
      "/town/list": {succeeded:true, data:{towns:[{name:"Fixture Town"}]}},
      "/player/list": {succeeded:true, data:{one:{name:"Player",character_guid:"player",location:"X=1 Y=2"}}},
      "/cargo/production": {source:"dedicated-entity",observedAt:capturedAt,sites:{A:{configs:[],statuses:[{slot:0,progress:.25,speed:1,flags:0}]}}},
      "/cargo/shipping": {observedAt:capturedAt,orders:{"1":{from:"a",to:"b",cargo:"Flour",distanceCm:100,companyAiLoaded:true}},receipts:[],companies:{},companyCount:2},
      "/cargo/drivers": {observedAt:capturedAt, drivers:[...vehicleKeys, "ai:17", "ai:"+vehicleId].map((id,i)=>({
        id,kind:"ai",name:"Truck",x:1,y:2,days:[{ago:0,income:200+i,cost:10,delivered:1,passengers:0}],
      }))},
    };
    if (req.url === "/company/list") {
      const companies = companyIds.map((guid,i)=>({guid,name:"Company "+i,owner:"Owner",vehicles:[{vehicle_id:vehicleId,vehicle_name:"FL1"}]}));
      // Exercise JSON int64 precision exactly as returned by the game's API.
      companies[0].vehicles.push({vehicle_id:"17", vehicle_name:"FL1 legacy"});
      res.end(JSON.stringify({succeeded:true,data:{companies}}).replaceAll('"'+vehicleId+'"',vehicleId));
    } else res.end(JSON.stringify(replies[req.url]));
  });
  upstream.listen(0,"127.0.0.1");
  await once(upstream, "listening");
  t.after(() => new Promise(resolve => upstream.close(resolve)));
  const source = 'http://127.0.0.1:' + upstream.address().port;
  let child;
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    await exited;
  }
  t.after(stop);
  let logs = "";
  async function start(withCargo) {
    child = spawn(process.execPath, ["server.ts"], {
      cwd:fileURLToPath(new URL("../",import.meta.url)),
      env: {PATH:process.env.PATH, MARKET_PORT:"0", MOTORTOWN_SERVER_ID:operatorId,
        MOTORTOWN_API_URL:source, MOTORTOWN_API_KEY:key, MOTORTOWN_HISTORY_DB:database,
        MARKET_ALLOWED_ORIGINS:"https://frontend.example", MOTORTOWN_PRODUCTION_URL:withCargo ? source+"/cargo/production" : ""},
      stdio:["ignore","pipe","pipe"],
    });
    child.stderr.on("data",b=>{logs+=b});
    const lines = createInterface({input:child.stdout});
    for await (const line of lines) {
      logs+=line;
      const match = /listening on port (\d+)/.exec(line);
      if (match) return source.replace(/:\d+$/, ":"+match[1])+"/api/market/";
    }
    throw Error("Market failed to listen: "+logs);
  }

  let base = await start(true);
  // Check storage directly before making any request to Market.
  const reader = new DatabaseSync(database, {readOnly:true});
  t.after(()=>reader.close());
  for (let i=0; i<100 && !reader.prepare("SELECT 1 FROM frames WHERE kind='driver'").get(); ++i) await delay(25);
  assert.ok(reader.prepare("SELECT 1 FROM frames WHERE kind='driver'").get());
  assert.ok(reader.prepare("SELECT 1 FROM frames WHERE kind='poi'").get());

  async function get(path) {
    const response = await fetch(base+path,{headers:{Origin:"https://frontend.example"}});
    assert.equal(response.status,200,path);
    assert.equal(response.headers.get("x-market-server-id"),operatorId);
    assert.equal(response.headers.get("access-control-allow-origin"),"https://frontend.example");
    const text = await response.text();
    assert.ok(!text.includes(key));
    return JSON.parse(text);
  }
  let frame = await get("dedicated");
  assert.equal(frame.Orders[0].CargoKey,"Flour");
  assert.equal(frame.Orders[0].Contract.total,2);
  assert.equal(frame.Points.a.Entity.statuses[0].progress,.25);
  assert.deepEqual(await get("regions"),[{name:"Fixture Town"}]);
  const fleet = (await get("drivers")).drivers;
  assert.deepEqual(fleet.map(d=>d.name),["Company 0","Company 1","Company 0"]);
  assert.deepEqual(fleet.map(d=>d.id),[...vehicleKeys,"ai:"+companyIds[0]+":17"]);
  const series = await get("history?kind=driver&id="+vehicleKeys[1]+"&seconds=3600");
  assert.deepEqual(series.series.find(s=>s.key==="dayProfit").points,[[capturedAt,191]]);
  const status = await get("status");
  assert.equal(status.protocolVersion,versions.protocols.market);
  assert.equal(status.capabilities.shipping.observedAt,capturedAt);
  assert.equal(status.capabilities.companyFleet.available,true);
  assert.equal((await fetch(base+"history?kind=bad")).status,400);
  assert.equal((await fetch(base+"drivers",{method:"POST"})).status,405);
  assert.equal((await fetch(base+"unknown")).status,404);
  assert.ok(officialHeaders.length && officialHeaders.every(k=>k===key));
  assert.ok(cargoHeaders.length && cargoHeaders.every(k=>k===undefined));

  await stop();
  cargoEnabled = false;
  base = await start(true);
  frame = await get("dedicated");
  assert.equal(frame.Orders[0].Key,"Cargo type · Pallet");
  assert.equal(frame.Orders[0].CargoKey,undefined);
  assert.equal(frame.Points.a.Entity,undefined);
  assert.equal((await get("drivers")).coverage,"players");
  const next = await get("status");
  assert.equal(next.capabilities.production.available,false);
  assert.equal(next.capabilities.official.available,true);
  const reopened = await get("history?kind=driver&id="+vehicleKeys[1]+"&seconds=3600");
  assert.deepEqual(reopened.series,series.series);
  await stop();
  officialOK = false;
  const before = cargoHeaders.length;
  base = await start(false);
  const failed = await fetch(base+"dedicated");
  assert.equal(failed.status,502);
  assert.ok(!(await failed.text()).includes(key));
  assert.equal(before,cargoHeaders.length);
  await stop();
  officialOK = true;
  const marketRows = () => reader.prepare("SELECT kind,shard,at,hex(payload) AS payload FROM frames WHERE source='market' ORDER BY kind,shard,at").all();
  const initialRows = marketRows();
  const waiting = new Promise(resolve => { onPending = resolve; });
  base = await start(false);
  const pendingResponse = await waiting;
  const stopped = stop();
  // Wait for the shutdown handler to close the listener before completing the upstream request.
  for (let i=0; i<100; i++) {
    try { await fetch(base+"status"); } catch { break; }
    await delay(5);
  }
  pendingResponse.end(JSON.stringify({succeeded:true,data:{}}));
  await stopped;
  assert.deepEqual(marketRows(), initialRows);
  assert.ok(!logs.includes(key));
});

test("a legacy SQLite database keeps its rows and is bound to one server on adoption", async () => {
  const temp = await mkdtemp(join(tmpdir(), "market-db-"));
  const path = join(temp,"legacy.sqlite");
  const {MarketHistory} = await import("../history.ts");
  const originalId = process.env.MOTORTOWN_SERVER_ID;
  try {
    const legacy = new DatabaseSync(path);
    legacy.exec("CREATE TABLE frames(kind TEXT NOT NULL, shard INTEGER NOT NULL, at INTEGER NOT NULL, source TEXT NOT NULL, payload BLOB NOT NULL, PRIMARY KEY(kind,shard,at,source)) WITHOUT ROWID");
    legacy.prepare("INSERT INTO frames VALUES ('overview',0,12345,'legacy',X'00')").run();
    legacy.close();
    process.env.MOTORTOWN_SERVER_ID = "fixture-a";
    const first = new MarketHistory(path);
    assert.equal(first.latest(),12345);
    first.close();
    process.env.MOTORTOWN_SERVER_ID = "fixture-b";
    assert.throws(()=> new MarketHistory(path), /another server/);
  } finally {
    if (originalId === undefined) delete process.env.MOTORTOWN_SERVER_ID;
    else process.env.MOTORTOWN_SERVER_ID = originalId;
    await rm(temp,{recursive:true,force:true});
  }
});
