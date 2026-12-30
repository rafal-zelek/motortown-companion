# Market API

A standalone, read-only HTTP service for Motor Town. Node 24 or later runs the TypeScript directly with built-in SQLite. It has no npm runtime dependencies.

## Run

Set `MOTORTOWN_API_URL` to the official Web API origin and provide `MOTORTOWN_API_KEY` through the process environment or a protected env file. Run `node server.ts` from this directory. With a protected env file, run `node --env-file=/path/to/market.env server.ts`. Only the Market process needs these credentials.

| Variable | Meaning |
| --- | --- |
| `MARKET_HOST`, `MARKET_PORT` | HTTP bind, default `127.0.0.1:33342`. The image binds all interfaces by default. |
| `MOTORTOWN_SERVER_ID` | Stable, public world identifier. Printable ASCII IDs without surrounding whitespace are returned verbatim. Other IDs are represented by their stable hash. Without an explicit ID the service hashes the official API address. |
| `MOTORTOWN_PRODUCTION_URL` | Optional full Cargo URL ending in `/cargo/production`. Shipping and drivers use the same origin. Omit for official-only collection. Legacy deployments using the implicit Cargo loopback must now supply their existing URL explicitly. |
| `MOTORTOWN_HISTORY_DB` | SQLite file path. Defaults to `$XDG_DATA_HOME/motortown-companion/market-<hash>.sqlite`, with `~/.local/share` as the data home fallback. |
| `MARKET_ALLOWED_ORIGINS` | Optional comma-separated browser origins for cross-origin reads. Same-origin proxying works with the default empty list. |

Point an ingress at the service for `/api/market/`. Vite proxies Market to `http://127.0.0.1:33342` by default. Set `MARKET_PROXY_TARGET` on Vite to override the origin and launch the dedicated view at the site root. The dedicated view and bundled Jeju map then work without the Go dev server.

`node server.ts`, the env-file form and `npm test` were run with Node 25 against no game server; the image was not built.

## Public reads

| GET path | Result |
| --- | --- |
| `/api/market/dedicated` | Official points, stock and orders plus fresh Cargo production and shipping when present. |
| `/api/market/regions` | Official town statistics array. |
| `/api/market/drivers` | Players and fresh exporter telemetry when available. A player without a character id gets an id derived from their account and the API key, which changes with the key. Owner-qualified AI vehicles have composite company/vehicle IDs. |
| `/api/market/history?kind=overview&id=server&seconds=3600` | The recorded values as series of points. `kind` is overview, poi, order or driver, `seconds` is 900, 3600 (default), 21600 or 86400. An unknown id has no series. Anything else, also another or a repeated parameter, gets 400. |
| `/api/market/status` | `protocolVersion: 1`, public `serverId`, latest `observedAt` and per-feature `capabilities`. Each of official, production, shipping, players, companyFleet and history reports `available` and `observedAt` (Unix seconds, null until observed). History availability means its database is readable. |

However many visitors read, the game server and the Cargo service get one request at a time per source: a result is shared for 5 seconds (`dedicated`), 2 seconds (`drivers`) or 30 seconds (`regions`), a failure for 5 seconds. `history` and `status` ask nobody.

All responses identify the server in `X-Market-Server-Id`. Official snapshot timestamps remain milliseconds in the legacy payload. An unavailable source retains its previous status observation time in the running process. History uses each source’s recorded time.

## Storage and cutover

One writer per server and database. Retain the same server ID, official URL (when used as identity), data directory and DB path. The collector samples on startup and every 30 seconds, including when there are no HTTP clients. Its rolling window is 24 hours.

History keeps the values that the charts show, not positions. Each row is a run: the values of one site, job or vehicle from one sample to another without a change or a missed sample. The key starts with the entity, so a chart reads only its own rows, however much else is stored. The 24-hour chart gets one value for every two minutes, the shorter ones get every sample; `intervalSeconds` in the answer says which. An answer is reused for 30 seconds. Old rows free their pages for new ones, so the file stops growing after a day. A file with another layout is emptied at startup and fills again.

The first start records the server identity. Later attempts to use that file for another identity fail at startup. For k3s use one replica with a single persistent writable directory (including SQLite WAL and SHM files) and stop-before-start rollout.

## Build and verification

Run `npm test` with Node 24+. `node bench/history.mjs` records a synthetic day of 408 sites and 783 jobs and measures the writer, the reads, and `/dedicated` while 50 clients read histories. Build the image from the repository root with `docker build -t motortown-market-api market-api`. To publish an approved release, tag and push the verified image as `ghcr.io/rafal-zelek/motortown-market-api:<version>`. The container runs as the Node user (UID 1000). Mount a writable directory and set `MOTORTOWN_HISTORY_DB` to a file on that volume.
