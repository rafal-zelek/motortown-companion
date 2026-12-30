import assert from "node:assert/strict";
import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";
import {test} from "node:test";

process.env.MOTORTOWN_SERVER_ID = "history-test";
const {MarketHistory, startHistory} = await import("../history.ts");
const day = 86400, now = Math.floor(Date.now() / 1000), t0 = now - 2 * day;

async function scratch(t) {
  const temp = await mkdtemp(join(tmpdir(), "market-history-"));
  t.after(() => rm(temp, {recursive: true, force: true}));
  return join(temp, "history.sqlite");
}
const frame = (at, stock, more = {}) => ({State: "ok", timestamp: at * 1000, PointCount: 1, OrderCount: 0, Orders: [],
  Points: Object.fromEntries(Object.entries(stock).map(([id, qty]) => [id, {In: {}, Out: {Flour: qty}}])), ...more});
const flour = history => history.series.find(s => s.key === "out/Flour")?.points;

test("a constant value is one run and still reads as samples, gaps stay gaps", () => {
  const store = new MarketHistory(":memory:");
  // Constant for five samples, changed for one, back, then two samples missing.
  [[0, 5], [30, 5], [60, 5], [90, 5], [120, 5], [150, 7], [180, 5], [270, 5], [300, 5]]
    .forEach(([at, qty]) => store.recordMarket(frame(t0 + at, {a: qty})));
  const points = flour(store.read("poi", "a", 900, t0 + 300)).map(([at, qty]) => [at - t0, qty]);
  assert.deepEqual(points, [[0, 5], [30, 5], [60, 5], [90, 5], [120, 5], [150, 7], [180, 5], [270, 5], [300, 5]]);
  // A window that begins and ends inside runs.
  assert.deepEqual(flour(store.read("poi", "a", 45, t0 + 105)).map(([at]) => at - t0), [60, 90, 105]);
  // In the 24-hour chart two minutes are one step: a long run stays, a short one may go, the latest value stays.
  assert.deepEqual(flour(store.read("poi", "a", day, t0 + 300)).map(([at, qty]) => [at - t0, qty]).at(-1), [300, 5]);
  assert.deepEqual(store.read("poi", "unknown", day, t0 + 300).series, []);
  assert.equal(store.latest(), t0 + 300);
  store.close();
});

test("reads are index lookups and positions are not kept", async t => {
  const path = await scratch(t), store = new MarketHistory(path);
  store.recordDrivers({observedAt: t0, coverage: "players", drivers: [{id: "player:1", kind: "player", name: "P", x: 1, y: 2, heading: 3, speedKmh: 4}]});
  assert.deepEqual(store.read("driver", "player:1", 900, t0).series.map(s => s.key), ["speed"]);
  store.close();
  const db = new DatabaseSync(path, {readOnly: true});
  const plan = db.prepare("EXPLAIN QUERY PLAN SELECT s.data FROM entities JOIN samples s ON s.entity=n WHERE kind=? AND id=? AND s.until>=?").all("poi", "a", 0);
  assert.equal(plan.length, 2);
  for (const {detail} of plan) assert.match(detail, /^SEARCH /);
  db.close();
});

test("the file stops growing after a day, and an older layout is replaced", async t => {
  const path = await scratch(t);
  const old = new DatabaseSync(path);
  old.exec("CREATE TABLE frames(at INTEGER); INSERT INTO frames VALUES (12345)");
  old.close();
  const store = new MarketHistory(path);
  assert.equal(store.latest(), null);
  const ids = Array.from({length: 20}, (_, i) => "site-" + i);
  const pages = new DatabaseSync(path, {readOnly: true});
  const size = () => pages.prepare("PRAGMA page_count").get().page_count;
  let afterDay;
  for (let n = 0; n < 3 * day / 300; n++) { // Every value changes and one site is new each time.
    const at = t0 + n * 300;
    store.recordMarket(frame(at, Object.fromEntries([...ids, "once-" + n].map(id => [id, n]))));
    store.prune(at);
    if (n === 320) afterDay = size();
  }
  assert.ok(size() <= afterDay * 1.05, `${afterDay} pages after a day, ${size()} after three`);
  assert.deepEqual(store.read("poi", "once-0", day, t0 + 60).series, []);
  assert.equal(flour(store.read("poi", "site-0", day, t0 + 3 * day - 300)).length, day / 300 + 1);
  pages.close();
  store.close();
});

test("the public query is strict, and one chart is read once for all visitors", async t => {
  process.env.MOTORTOWN_HISTORY_DB = await scratch(t);
  const read = t.mock.method(MarketHistory.prototype, "read");
  const history = startHistory(async () => frame(now, {a: 1}), async () => { throw Error(); });
  t.after(() => history.close());
  await new Promise(resolve => setImmediate(resolve));
  const get = query => history.read(new URLSearchParams(query));
  for (const query of ["kind=poi&id=a&seconds=3601", "kind=poi&id=a&seconds=3600.0", "kind=poi&id=a&seconds=60", "kind=poi&id=a&x=1",
    "kind=poi&id=a&id=a", "kind=route&id=a", "kind=poi", "kind=poi&id=" + "a".repeat(513)]) assert.equal(get(query), undefined, query);
  assert.equal(read.mock.callCount(), 0);
  const body = get("kind=poi&id=a&seconds=3600");
  assert.equal(flour(JSON.parse(body))[0][1], 1);
  for (const query of ["id=a&kind=poi", "seconds=3600&kind=poi&id=%61"]) assert.equal(get(query), body);
  assert.equal(read.mock.callCount(), 1);
  get("kind=poi&id=a&seconds=900");
  assert.equal(read.mock.callCount(), 2);
});
