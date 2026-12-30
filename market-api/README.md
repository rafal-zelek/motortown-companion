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

Point an ingress at the service for `/api/market/`. Vite proxies Market to `http://127.0.0.1:33342` by default. Set `MARKET_PROXY_TARGET` on Vite to override the origin and launch the dedicated view at the site root. The dedicated view and bundled Jeju map then work without the Go dev server. The local snapshot preview still reads the Mac Companion snapshot.

`node server.ts`, the env-file form and `npm test` were run with Node 25 against no game server; the image was not built.

## Public reads

| GET path | Result |
| --- | --- |
| `/api/market/dedicated` | Official points, stock and orders plus fresh Cargo production and shipping when present. |
| `/api/market/regions` | Official town statistics array. |
| `/api/market/drivers` | Players and fresh exporter telemetry when available. Owner-qualified AI vehicles have composite company/vehicle IDs. |
| `/api/market/history?kind=overview&id=server&seconds=3600` | Compressed SQLite samples decoded to metric series. Supported kinds are overview, poi, route, order and driver. Window is 60–86400 seconds. |
| `/api/market/status` | `protocolVersion: 1`, public `serverId`, latest `observedAt` and per-feature `capabilities`. Each of official, production, shipping, players, companyFleet and history reports `available` and `observedAt` (Unix seconds, null until observed). History availability means its database is readable. |

All responses identify the server in `X-Market-Server-Id`. Official snapshot timestamps remain milliseconds in the legacy payload. An unavailable source retains its previous status observation time in the running process. History uses each source’s recorded time.

## Storage and cutover

One writer per server and database. Stop the Vite collector before starting this process on its file. Stop the new writer before rollback. Retain the same server ID, official URL (when used as identity), data directory and DB path. The collector samples on startup and every 30 seconds, including when there are no HTTP clients. Its rolling window is 24 hours.

The existing frames table, primary key, index, compressed row layout, WAL mode and default path are compatible with the Vite collector. The first standalone start records the server identity in a separate table. Existing Vite files carry no identity, so verify their association before first use. Later attempts to use that file for another identity fail at startup. For k3s use one replica with a single persistent writable directory (including SQLite WAL and SHM files) and stop-before-start rollout.

## Build and verification

Run `npm test` with Node 24+. Build the image from the repository root with `docker build -t motortown-market-api market-api`. To publish an approved release, tag and push the verified image as `ghcr.io/rafal-zelek/motortown-market-api:<version>`. The container runs as the Node user (UID 1000). Mount a writable directory and set `MOTORTOWN_HISTORY_DB` to a file on that volume.
