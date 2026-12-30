import assert from "node:assert/strict";
import { test } from "node:test";
import { detectLang, gpsMod, homeRow } from "./home-mods.ts";

const mod = (id: string, state: string, more = {}) => ({
  id,
  name: id === gpsMod ? "GPS Integration" : id,
  state,
  installedVersion: state === "notInstalled" ? null : "1.0.0",
  ...more,
});
const overview = (...mods: ReturnType<typeof mod>[]) => ({
  game: { running: false },
  repositories: [{ mods: mods.slice(0, 1) }, { mods: mods.slice(1) }],
});

test("the most urgent thing wins", () => {
  assert.equal(homeRow("en").status, "Loading mods…");
  assert.equal(homeRow("en", undefined, true).status, "Could not load mods.");
  const fresh = homeRow("en", overview(mod(gpsMod, "notInstalled")));
  assert.equal(fresh.status, "No mods installed");
  assert.match(fresh.hint, /^Install GPS Integration/);
  assert.deepEqual(fresh.action, {
    do: "install",
    id: gpsMod,
    name: "GPS Integration",
  });
  const other = homeRow(
    "en",
    overview(mod(gpsMod, "notInstalled"), mod("a.b", "installed")),
  );
  assert.equal(other.status, "1 mod installed");
  assert.equal(other.action, undefined);
  const update = overview(
    mod(gpsMod, "updateAvailable"),
    mod("a.b", "installed"),
  );
  assert.equal(homeRow("en", update).status, "1 update available");
  assert.match(homeRow("en", update).hint, /^Nothing updates by itself/);
  const broken = homeRow(
    "en",
    overview(mod(gpsMod, "updateAvailable"), mod("a.b", "needsRepair")),
  );
  assert.deepEqual(
    [broken.status, broken.action],
    ["Needs repair", { do: "repair", id: "a.b", name: "a.b" }],
  );
});

test("mods older than the game are named, or counted", () => {
  const old = { gameChanged: true };
  const one = homeRow("pl", overview(mod(gpsMod, "installed", old)));
  assert.match(one.hint, /^Mod GPS Integration zainstalowano/);
  assert.equal(one.warn, true);
  const two = overview(
    mod(gpsMod, "installed", old),
    mod("a.b", "installed", old),
  );
  assert.match(homeRow("en", two).hint, /^2 mods were/);
  assert.match(homeRow("pl", two).hint, /^2 mody /);
  assert.equal(homeRow("pl", two).status, "2 zainstalowane mody");
});

test("Polish only when the browser prefers it", () => {
  assert.equal(detectLang(["pl-PL", "en"]), "pl");
  assert.equal(detectLang(["en-US", "pl"]), "en");
  assert.equal(detectLang([]), "en");
});
