import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {once} from "node:events";
import {createServer} from "node:http";
import {test} from "node:test";

const steamId = "76561198000000001";

test("a player without a character id gets an id that does not reveal the account", async t => {
  const upstream = createServer((req, res) => res.end(JSON.stringify({succeeded: true, data: {one: {name: "P", unique_id: steamId, location: "X=1 Y=2"}}})));
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  t.after(() => { upstream.closeAllConnections(); upstream.close(); });
  process.env.MOTORTOWN_API_URL = "http://127.0.0.1:" + upstream.address().port;
  delete process.env.MOTORTOWN_PRODUCTION_URL;
  async function id(key, copy) {
    process.env.MOTORTOWN_API_KEY = key;
    const {driverFeed} = await import("../drivers.ts?" + copy); // As in a new process.
    const [player] = (await driverFeed()()).drivers;
    assert.match(player.id, /^player:[0-9a-f]{24}$/);
    return player.id;
  }
  const first = await id("key-a", 1);
  assert.notEqual(first, "player:" + createHash("sha256").update(steamId).digest("hex").slice(0, 24));
  assert.equal(await id("key-a", 2), first);
  assert.notEqual(await id("key-b", 3), first);
  assert.notEqual(await id("", 4), await id("", 5));
});
