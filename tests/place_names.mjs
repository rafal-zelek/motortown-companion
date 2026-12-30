// Run with: node tests/place_names.mjs (Node 23+ strips the types itself).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { findPlaces, title } from "../frontend/src/map/search.ts";

const places = JSON.parse(
  await readFile(new URL("../frontend/src/pois.json", import.meta.url)),
);
const name = (name, k = "industry") => title({ k, name });
assert.equal(name("Industry · SinChang GasStation"), "Sinchang Gas Station");
assert.equal(
  name("Industry · SeoGuiPo DownTown FurnitureFactory2"),
  "Seoguipo Downtown Furniture Factory 2",
);
assert.equal(name("Gujwa_ContainerHouse", "house"), "Gu-Jwa Container House");
assert.equal(name("BurgerJoint Jeju", "cargo"), "BurgerJoint Jeju");
assert.equal(name("Industry #505"), "Industry #505");
for (const p of places.filter((p) => p.name.includes(" · ") || p.k === "house"))
  assert.doesNotMatch(title(p), / · |_|DownTown/);

const from = [0, 0];
const gas = findPlaces(places, { query: "gas station", from });
assert.ok(gas.length > 5);
assert.ok(gas.every((r, i) => !i || r.meters >= gas[i - 1].meters));
assert.ok(gas.some((r) => r.title === "Sinchang Gas Station"));
const twins = gas.filter((r) => r.title === "Joil Gas Station" && r.side);
assert.equal(new Set(twins.map((r) => r.side)).size, 2);
assert.ok(findPlaces(places, { kind: "fuel", from }).every((r) => r.p.k === "fuel"));
console.log("PASS place names, distance order, categories");
