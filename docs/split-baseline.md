# Companion split baseline · 29 December 2026

## Reference inventory

| Reference | Captured evidence | Behavior to preserve |
| --- | --- | --- |
| Product main at `55f33c53dce96daccf1c3c29bea78f3d23821a72` | Merges EXE changes at `da45ad0` and POI/stock changes at `910e3ee` | Bundled Vue, local GPS, multiplayer waypoint replacement, two Steam profiles (27589408 and 27623177), order board, supply graph, measured stock and production. Legacy Market keys AI by vehicle number alone. |
| Downloads dev frontend | Checkout at `961c28b` plus working files. The 28 Dec operations record identifies this as the LAN Vite working directory. | Current Market driver join, history and vehicle report. Shared Market components match the EXE worktree byte for byte. Downloads additionally has an unreferenced `ChainGraph.vue`; its `App.vue` requires `gameWritable` for the local target action. |
| EXE worktree | `da45ad0` plus installer, launcher and Market edits. Local built EXE SHA-256 `9b63d162e7bda01bd249b2a6286caf4a03d1036a4410a056d928c96ae46064f4`. | Launcher adds managed-install records, compatible updates and layout checks. The local-target gate follows the multiplayer change in main. The EXE build predates the archived FL1 report; the hash identifies a binary and does not attest those later source edits. |
| Infrastructure PR 514 | Reviewed ref `ec7e95648c382e232c5b883123aff33a8d525576`. | Checkpoints per owner and world, trailer recovery and guarded worker resume. Keep the distinction between requested, present, unavailable and offline. Apps and Market reads run independently of resume. |
| Later server source snapshots | `mt-checkpoint-restore/apps/motortown` has the same checkpoint code as PR 514. Its two changed runtime files are `mod/ProductionExport/Scripts/Drivers.lua` and `cargo-api/drivers.py`. | Scoped company AI identity, actor-specific daily financial rows, auto-repair at ≤10% condition with matching online owner. One request per low-condition episode; the game performs maintenance and billing. Historical staging directories also contain operator-specific recovery probes. |
| Recorded game/cluster responses | Archived 28 Dec 23:46 UTC driver response carried FL1 and Liliput under two company GUIDs with vehicle number 24. At 23:50 UTC the FL1 response included four daily rows. Startup logs at 29 Dec 02:04 UTC reported auto-repair enabled at 10%. A separate native response at Unix second 1798478660 reported build `d3ace2d578b64743a37f647feb39e4ef`, 408 sites, 655 recipes/slots, 4 in progress. | These are timestamped observations. The repair log establishes registration only. The currently loaded file hashes, a completed repair/bill and a successful post-reconnect resume require runtime evidence. |

Selected working-source SHA-256 digests for comparison across checkouts:

| File | SHA-256 |
| --- | --- |
| Shared frontend `market-drivers.ts` | `3ebd6a968c7dd69a66fb48d6e816d5ba4f40d07e73fd8c11be3149356f0a1f48` |
| Shared frontend `market-history.ts` | `6aca65554b90add0f3be5cbcc4384ca8bd46c750cb61e205a3562f6d56b21c5e` |
| Shared frontend `src/market/VehicleReport.vue` | `de16e69894f5b8c70b06c29bd590a7366f058248ab1d343386d0f5fc9e4026af` |
| Server `Checkpoint.lua` | `a9ecb15a7ae51eefd7252468d7d2fb78b17c1c97590b936f665f31e155ee676b` |
| Server `Drivers.lua` | `3db4ee15d6a52aa2463448aa7db94d91173f4511f7e0a11812e3dc4ac4015c46` |
| Server `cargo-api/drivers.py` | `510f4c70a38818050caed799b03c22d27147fd810b175d80d723b92a58b9e3f4` |

## Public Market reads consumed by Vue

All four baseline routes accept GET. The legacy dedicated response uses Unix milliseconds in `timestamp`. Actor, production, ledger and history observations use Unix seconds. Locations and distances from Unreal use centimetres. Optional properties may be absent from JSON.

| Path under `/api/market/` | Minimum consumer contract |
| --- | --- |
| `dedicated` | `{State:"ok",timestamp,PointCount,OrderCount,Points,Orders}`. Lowercase site GUID keys join the points and order endpoints. Stock maps `In`/`Out` and capacities use concrete SKU keys. An order has `ID,From,To,Key,Qty,Distance,Flags`; parsed contract terms include available/total. The official category survives optional SKU enrichment. Optional `Entity`, `ProductionObservedAt`, `Ledger`, cargo SKU, tariff, climb and AI loading evidence retain their sources. Official failure returns HTTP 502. |
| `drivers` | `{observedAt,coverage,drivers}` with coverage `players` or `all`. Actor ID, kind, name and XY are required. Heading, speed, vehicle, manifest and daily financial rows are optional. Empty cargo means observed empty. Official players remain visible when Cargo is unavailable. An unavailable driver feed returns HTTP 503. |
| `regions` | Array of towns from the game's town list; may be empty. Upstream failure returns HTTP 503. |
| `history?kind=…&id=…&seconds=…` | `kind ∈ {overview,poi,route,order,driver}`; 60–86400 seconds inclusive, default 3600. Returns `{kind,id,from,to,intervalSeconds,series:[{key,label,unit,points:[[unixSeconds,value],…]}]}`. Individual series contain recorded samples only. Invalid query returns HTTP 400. |

The migration adds `GET /api/market/status` with integer `protocolVersion`, `serverId`, `observedAt` and per-function `capabilities` (official, production, shipping, players, companyFleet, history). Each capability carries `available` and a nullable observation time. Market responses identify their server through `X-Market-Server-Id`. This addition belongs to the standalone process; the four legacy views predate it.

## Private Cargo reads consumed by Market

| Path | Join, freshness and fallback |
| --- | --- |
| `/cargo/production` | `{source:"dedicated-entity",observedAt,sites}`. Lookup by uppercase site GUID. `configs[]` and `statuses[]` join by slot. Concrete `inputs/outputs` and category `inputTypes/outputTypes` stay separate. Baseline accepts ages −2 through 40 s inclusive. After expiry omit entity/production observations and continue reading official inventory. |
| `/cargo/shipping` | `{observedAt,orders,receipts,companies,companyCount,…}`. Match order ID and both site IDs before attaching the concrete cargo, distance, optional climb/loading evidence and tariff. Baseline accepts ages −2 through 40 s. Official contracts and category remain when shipping expires. Company receipts and player rewards have their own scope. |
| `/cargo/drivers` | `{observedAt,drivers,coverage}`. Baseline accepts ages ≥−2 and <20 s; the private driver endpoint can expire its own sample earlier. Market joins `ai:<UPPERCASE_COMPANY_GUID>:<decimal_vehicle_id>` to the official player-company roster. Preserve decimal int64 IDs without float rounding. A legacy unscoped ID can be used only when unique in the roster. A vehicle's optional `days[]` records `ago,income,cost,delivered,passengers`. |

Baseline collection samples every 30 s. History retains 86400 s and uses SQLite compressed rows keyed by `kind,shard,at,source`. Default filename includes the first 16 hex digits of SHA-256 of `MOTORTOWN_SERVER_ID` or the official API URL (fallback `local`). The explicit database path overrides the default. Keep the same server identity and path when transferring an existing writer.

## Replay data and recorded results

`tests/fixtures/market-baseline.json` contains three inputs: a static graph edge, official endpoint responses, and optional Cargo frames. Site/actor IDs, company/player labels, vehicle positions, order number and gap chronology are fixture data. Static POI positions, the Santa recipe/stock and contract measurements come from a saved Market snapshot at 1798502374081 ms (409 sites, 709 orders, production observed at 1798502372 s; source SHA-256 `7b3b7f319bc8bd511a65d3125fb2354557309524d7db4826ce67e69b63da9956`). The fixture is a three-site, one-order reduction. Driver values come from the separate archived FL1 response. The replay refreshes the upstream observation clock to exercise freshness checks.

| Scenario | Recorded result |
| --- | --- |
| Offline/static | The Jeju graph permits Factory_Toy → Store_SantaCabin for ToyBoxes. Live order count and stock are unknown. Offline GPS reference lane route from `[-27019,-116946,0]` to `[358652,1422084,0]` at yaw 0 spans 23429 m, 18 min, 401 points/IDs, first node 11027 and last 4301. |
| Official only | A Pallet contract from Seongsan Warehouse has 7/7 available/total, base payment 9580. Santa has 10 CornPallet, 0 ToyBoxes and 0 GiftBox_01. The response omits the order SKU and the slots. Only player positions are reported. |
| Official + Cargo | The same order resolves to CornPallet. Santa slot 1 uses 1 ToyBoxes + 1 Pallet category for 10 GiftBox_01 in 60 s. Slot 2 uses 5 ToyBoxes + 1 Container category for 50 in 120 s. Both progress values are zero. The full recorded snapshot had no inbound order for ToyBoxes at Santa. |
| FL1 identity and income | Company A/24 = FL1, Company B/24 = Liliput. A bare ambiguous 24 is discarded. FL1 at game day −2 earned 3598 − 715 = 2883 cr and delivered 4 units. At day 0, 3668 − 351 = 3317 cr. |
| Telemetry gap | Isolated SQLite replay receives observations 90 s apart with two missing 30 s ticks. The FL1 dayProfit series returns the original two timestamps. |

With Node 24.6+ and frontend dependencies installed in the legacy checkout, run from the product root:

```sh
node tests/replay-market-baseline.mjs vite-main /path/to/55f33c5
node tests/replay-market-baseline.mjs vite /path/to/exe-or-downloads-overlay
node tests/replay-market-baseline.mjs service /path/to/standalone-market-checkout
(cd frontend && npm ci && npm run build)
go test ./internal/routing ./cmd/companion -count=1
```

The Vite and service modes use loopback upstreams, a fixture key and in-memory SQLite. The main-reference mode asserts the old collision behavior and absent daily series. The overlay and service modes require scoped vehicle identity and daily series. GPS checks also cover native-target matching, waypoint handoff, the local navigation gate and one-way lanes. The fixtures do not establish Windows input/phone behavior, pod file equivalence or delivery-to-chart latency on a live server.
