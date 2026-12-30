import assert from "node:assert/strict";
import { test } from "node:test";
import { demoReply } from "./demo.ts";
import { label, withRecipes, type Point, type Snapshot } from "./economy.ts";
import { duration, list } from "./format.ts";
import { filterJobs, listJobs, sortJobs, tripMinutes, type JobFilter } from "./jobs.ts";
import { healthSentence, siteHealth } from "./opportunities.ts";
import { driverState, nearestSite, siteNames } from "./places.ts";
import { supplyPlanner } from "./supplyPlan.ts";

const point = (over: Partial<Point> = {}): Point => ({ X: 0, Y: 0, Class: "", Name: "Bakery", Share: null, In: {}, Out: {}, InputCap: {}, OutputCap: {}, Production: null, ...over });
const recipe = (slot: number, inputs = {}, outputs = {}, inputTypes = {}) => ({ slot, seconds: 60, inputs, inputTypes, outputs, outputTypes: {} });
const status = (slot: number, progress: number) => ({ slot, progress, speed: 1, flags: 0 });
const order = (over: Partial<Snapshot["Orders"][number]> = {}) => ({ ID: 1, Key: "Cargo type · Pallet", From: "a", To: "b", Qty: 8, Distance: 1000000, Flags: 0, CargoKey: "CornPallet", Contract: { available: 8, total: 10, basePayment: 1000 }, ...over });
const snapshot = (Points: Snapshot["Points"], Orders = [order()]): Snapshot => ({ timestamp: 0, State: "ok", OrderCount: 1, PointCount: 2, Points, Orders });
const jobs = (frame: Snapshot, options = {}) =>
  listJobs(frame, { name: (id) => id, health: new Map(Object.entries(frame.Points).map(([id, p]) => [id, siteHealth(p)])), ...options });
const all: JobFilter = { search: "", cargo: "", trailer: "", maxKm: 0, readyOnly: true, aiOnly: false, easyOnly: false };
const noRoads = async () => { throw Error("offline"); };

test("a site without enough input is stopped and says what it needs", () => {
  const health = siteHealth(point({ In: { CornPallet: 2 }, Entity: { configs: [recipe(1, { CornPallet: 5 })], statuses: [status(1, 0)] } }));
  assert.equal(health.state, "stopped");
  assert.equal(healthSentence(health), "It needs 3 more Corn Pallet.");
});
test("unreported stock is never a shortage", () => {
  assert.equal(siteHealth(point({ Entity: { configs: [recipe(1, { CornPallet: 5 }, {}, { 3: 1 })], statuses: [] } })).state, "working");
});
test("a running batch with no input for the next one is slowed, not stopped", () => {
  assert.equal(siteHealth(point({ In: { CornPallet: 0 }, Entity: { configs: [recipe(1, { CornPallet: 5 })], statuses: [status(1, 0.4)] } })).state, "slowed");
});
test("a full store stops a site", () => {
  const health = siteHealth(point({ Out: { CornPallet: 19 }, OutputCap: { CornPallet: 20 }, Entity: { configs: [recipe(1, {}, { CornPallet: 5 })], statuses: [status(1, 0)] } }));
  assert.deepEqual([health.state, health.recipes[0].full[0].clear], ["stopped", 4]);
});
test("a type input counts every cargo of that type", () => {
  const site = (qty: number) => siteHealth(point({ In: { CornPallet: qty, RicePallet: 1 }, Entity: { configs: [recipe(1, {}, {}, { 3: 4 })], statuses: [status(1, 0)] } })).state;
  assert.deepEqual([site(3), site(2)], ["working", "stopped"]);
});

test("pay follows the load that fits and is in stock", () => {
  const frame = snapshot({ a: point({ Out: { CornPallet: 6 } }), b: point() });
  const [job] = jobs(frame);
  assert.deepEqual([job.load, job.pay, job.km], [6, 600, 10]);
  assert.equal(job.perHour, 600 * 60 / tripMinutes(10));
  assert.equal(jobs(frame, { capacity: 2 })[0].pay, 200);
});
test("without the server mod jobs stay visible, with a straight-line distance", () => {
  const frame = snapshot({ a: point(), b: point({ X: 300000, Y: 400000 }) }, [order({ CargoKey: undefined, Distance: 0 })]);
  const [job] = filterJobs(jobs(frame), { ...all, trailer: "Tanker" });
  assert.deepEqual([job.km, job.routed, job.stock, job.cargo], [5, false, undefined, "Pallet cargo"]);
});
test("a job that ends a stoppage ranks as most needed", () => {
  const frame = snapshot({ a: point({ Out: { CornPallet: 9, RicePallet: 9 } }), b: point({ In: { CornPallet: 0 }, Entity: { configs: [recipe(1, { CornPallet: 5 })], statuses: [status(1, 0)] } }) },
    [order({ ID: 1, CargoKey: "RicePallet", Contract: { available: 8, total: 8, basePayment: 9e6 } }), order({ ID: 2 })]);
  assert.deepEqual(sortJobs(jobs(frame), "need").map((j) => [j.id, j.need]), [[2, 3], [1, 0]]);
  assert.deepEqual(sortJobs(jobs(frame), "hour").map((j) => j.id), [1, 2]);
});
test("jobs without stock are hidden only while asking for ready jobs", () => {
  const list = jobs(snapshot({ a: point({ Out: { CornPallet: 0 } }), b: point() }));
  assert.deepEqual([filterJobs(list, all).length, filterJobs(list, { ...all, readyOnly: false }).length], [0, 1]);
  assert.equal(list[0].perHour, undefined);
});
test("search matches every word across cargo and both sites", () => {
  const list = jobs(snapshot({ a: point({ Out: { CornPallet: 9 } }), b: point() }));
  assert.equal(filterJobs(list, { ...all, search: "corn b" }).length, 1);
  assert.equal(filterJobs(list, { ...all, search: "corn zzz" }).length, 0);
});

test("duplicate site names get a number", () => {
  assert.deepEqual([...siteNames({ y: point(), x: point(), z: point({ Name: "Mill" }) }).values()], ["Bakery (1)", "Bakery (2)", "Mill"]);
});
test("a loaded AI truck standing on the road is stuck; at a site it is waiting", () => {
  const truck = { id: "t", kind: "ai" as const, name: "", vehicle: "Titan", x: 0, y: 0, speedKmh: 0, cargo: [{ key: "Fuel", qty: 1 }] };
  assert.equal(driverState(truck, 2), "stuck");
  assert.equal(driverState(truck, 0.1), "waiting");
  assert.equal(driverState({ ...truck, speedKmh: 40 }, 2), "driving");
  assert.equal(nearestSite({ x: 0, y: 0 }, [{ id: "far", name: "Far", x: 900000, y: 0 }, { id: "near", name: "Near", x: 100000, y: 0 }])?.id, "near");
});
test("names and numbers read as words", () => {
  assert.equal(label("Cargo type · None"), "Unspecified cargo");
  assert.equal(label("NewShinyCargo_01"), "New Shiny Cargo 01");
  assert.deepEqual([duration(42), duration(180), duration(3900), duration(90000)], ["42 s", "3 min", "1 h 5 min", "1 day"]);
  assert.equal(list(["a", "b", "c"]), "a, b and c");
});

test("the demo server answers like the real one and has work to show", async () => {
  const at = 1.8e9;
  const frame = await demoReply("dedicated", noRoads, at) as Snapshot;
  const states = new Set(Object.values(frame.Points).map((p) => siteHealth(p).state));
  assert.deepEqual([...states].sort(), ["slowed", "stopped", "store", "working"]);
  const list = jobs(frame);
  assert.ok(list.length > 300 && list.some((j) => j.need === 3));
  assert.ok(list.every((j) => j.km > 0 && j.pay! >= 0));
  const site = Object.keys(frame.Points).find((id) => siteHealth(frame.Points[id]).state === "stopped")!;
  assert.doesNotThrow(() => supplyPlanner(frame).expand({ site, slot: 1 }));
  assert.equal(((await demoReply("drivers", noRoads, at)) as { drivers: unknown[] }).drivers.length, 12);
  assert.equal(await demoReply("nothing", noRoads, at), undefined);
  // Live value and history come from the same function of time.
  const key = Object.keys(frame.Points[site].In!)[0];
  const past = await demoReply(`history?kind=poi&id=${site}&seconds=900`, noRoads, at) as { series: { key: string; points: number[][] }[] };
  assert.equal(past.series.find((s) => s.key === "in/" + key)!.points.at(-1)![1], frame.Points[site].In![key]);
});
test("recipes come from the game catalogue when the server reports none", async () => {
  const frame = await demoReply("dedicated", noRoads, 1.8e9) as Snapshot;
  assert.equal(withRecipes(frame), frame);
  for (const p of Object.values(frame.Points)) delete p.Entity;
  const filled = withRecipes(frame);
  assert.ok(filled.catalogRecipes && Object.values(filled.Points).filter((p) => p.Entity).length > 80);
});
