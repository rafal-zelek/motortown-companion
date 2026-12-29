# Production Export, the dedicated server mod

`rafal.production-export` is a server-side Lua mod for Motor Town dedicated servers. It exports live production, shipping and vehicle data, can repair company vehicles, can restore fleets after a restart and can log where AI trucks get stuck. It is distributed only through [MotorTown Mod Federation](https://github.com/rafal-zelek/motortown-mod-federation), whose host loads the mod and supplies its settings.

## Install

Follow [Getting started](https://github.com/rafal-zelek/motortown-mod-federation/blob/main/docs/getting-started.md#server-operator) to set up `mtpm` and the server profile. With the server stopped, run:

```sh
mtpm add https://github.com/rafal-zelek/motortown-companion/dedicated@1.0.0-rc.4 \
  --file server.toml --feature auto_repair=true
```

The version after `@` is the mod's package version, not a GitHub tag. Only release candidates exist so far; `@latest` skips candidates, so name the candidate. Mod releases are tagged `v0.Y.Z` or `v0.Y.Z-rc.N` in this repository, apart from the application's releases; `mtpm` finds the release that carries the requested version. `mtpm` checks that GitHub attests the release was built from this repository; there is no key to fetch.

## Migrate from the ZIP install

Follow this order if the server runs the former `dedicated-prod.zip` or `dedicated-dev.zip`. Old and new mods running side by side repair vehicles twice (possibly billing twice), resume fleets twice and keep two sets of checkpoints.

1. Stop the server and make sure the game process has exited.
2. Back up the old `fleet-checkpoints/` directory (by default `Z:/runtime/fleet-checkpoints/` as the game saw it).
3. Move the whole old loader out of `<game-root>/MotorTown/Binaries/Win64/`, to a place outside the game: `dwmapi.dll` and the `ue4ss/` directory. `mtpm` installs its own and refuses files it does not own. This removes the legacy mods `ue4ss/Mods/ProductionExport/` and `ue4ss/Mods/ProductionExportReload/` (dev ZIP only) and their `ProductionExport : 1` and `ProductionExportReload : 1` lines in `ue4ss/Mods/mods.txt`. If you added other mods or settings there, carry them over after step 5, never these two folders or lines.
4. If your start command runs `checkpoint-entrypoint.py`, remove the wrapper and keep the game command it was given. `MT_ENABLE_RESUME` and `MT_ENABLE_AUTO_REPAIR` are no longer read.
5. Install with `mtpm` as under [Install](#install). Turn on what you used before: `--feature resume=true`, `--feature auto_repair=true`.
6. Check that `<game-root>/mtmod/data/rafal.production-export/` exists and that the game account can write to it.
7. Move the `fleet-*` files from the old `fleet-checkpoints/` directory into it, without renaming or editing them. No tool does this. A server started without them records the fleets it sees as new checkpoints. Checkpoints added later are merged.
8. Start the server.
9. Verify. `production-probe.log` in the data directory has a new `start` line, `auto-repair enabled ...` if you enabled it, and no `not started` or `cannot be written` lines. The UE4SS log has no `[MTModHost] mod rafal.production-export is inactive`. With `telemetry` on, `production-*.tsv` files appear.

A Cargo service that reads the old `production-export/` directory must be pointed at the data directory; see [Cargo HTTP service](#cargo-http-service).

## Settings

[`creator-release.toml`](../creator-release.toml) defines the settings, their defaults and the mod version. Set them with `--feature` and `--config`, or in the server profile. Changes take effect on restart.

| Setting | Default | Effect |
| --- | --- | --- |
| feature `telemetry` | `true` | Writes production, shipping, driver and cargo-reward files. |
| feature `auto_repair` | `false` | Requests maintenance, billed by the game, for AI company vehicles in low condition. Works without `telemetry`. |
| feature `resume` | `false` | Saves player fleets and restores them after a restart. |
| feature `stuck_log` | `false` | Logs where AI trucks get stuck. Only observes; see [Finding where AI trucks get stuck](#finding-where-ai-trucks-get-stuck). |
| config `auto_repair.threshold` | `0.10` | Remaining condition, 0 to 1, at or below which a vehicle is repaired. |
| config `resume.checkpoint_interval` | `5` | Whole seconds between fleet samples, 5 to 300. |
| config `stuck_log.interval_seconds` | `3` | Whole seconds between truck samples, 1 to 60. |
| config `stuck_log.window_seconds` | `45` | Whole seconds without progress that make a truck stuck, 10 to 600 and at least three intervals. |
| config `stuck_log.radius_m` | `3` | Metres within which a truck counts as not moving, 0.5 to 50. |

## Data directory

The mod keeps every runtime file directly in `<game-root>/mtmod/data/rafal.production-export/`, the data directory that Federation supplies. `mtpm` creates it. The mod cannot create directories, so it must exist and be writable by the game process. If it is missing or read-only the mod keeps running (auto-repair still works) and reports the failed writes, but its data is not saved.

**Never create, restore or mount the data directory while the game is running.** Stop the server first. The mod checks the files before each write and merges checkpoints that appear late, but stopping the server first is still the safe way.

| File | Written by | Content |
| --- | --- | --- |
| `production-0.tsv`, `production-1.tsv` | `telemetry` | Delivery site production, written alternately. |
| `shipping-0.tsv`, `shipping-1.tsv` | `telemetry` | Delivery orders and company receipts, written alternately. |
| `drivers-0.tsv`, `drivers-1.tsv` | `telemetry` | Player and AI vehicle positions and loads, written alternately. |
| `cargo-rewards.tsv`, `cargo-rewards.tsv.previous` | `telemetry` | Player cargo reward amounts, rotated at 512 KiB. |
| `stuck-events.tsv`, `stuck-events.tsv.previous` | `stuck_log` | Stuck AI trucks, rotated at 512 KiB. |
| `fleet-<world>-<player>-0`, `-1`, `-slow` (and `.tmp` while writing) | `resume` | Fleet checkpoints. Keep these across updates. |
| `resume-request`, `resume-<token>`, `resume.tmp`, `admin.lock` | `resume-all.sh` and `resume` | Operator resume request and its reply. |
| `write-test` | `resume` | Created and removed at startup and when no checkpoint is found for a player. |
| `production-probe.log`, `production-probe.log.previous` | always | Mod log, rotated at 512 KiB. |

Checkpoints contain player data. Limit the directory to the account that runs the game and the tools you trust with that data, and let only one server write to it.

## Fleet checkpoints

With `resume` enabled the mod saves fleets from inside the game process. Each player's fleet is sampled every `checkpoint_interval` seconds and written only when it changed. A killed or stopped server resumes from the last sample, so up to one interval of changes can be lost. Data is handed to the operating system without an fsync; a power or kernel failure can lose more, usually no more than about ten minutes, thanks to the slow copy.

Two recent generations and a slow copy, refreshed about every ten minutes, are kept per character and world. The slow copy is used only when both recent files are missing or damaged. If nothing usable is left, or a recent file uses another format version, the mod logs it once, leaves the files alone and neither saves nor resumes that player. Move the named files away to start over.

Resuming requires the platform account behind the live controller, read from the player's own company or from a vehicle of that character which the controller is using. Without it, or when sources disagree, nothing is requested and the saved fleet is kept. A player without a company may therefore have to use one of their own vehicles before missing trailers return.

A trailer that was saved hitched is hitched again when it and its truck both return loose within 25 m of each other. This is requested once per login. For a truck whose AI driver the game already started, the mod asks as early as possible and only while the truck is nearly standing; it cannot stop a truck that has left and never moves a trailer to it. If the mod itself hands a truck back to its AI driver, it first waits up to two minutes for the trailer and logs `starts without trailer` if that time runs out.

Until the hitch has been seen once, the checkpoint keeps the saved truck and cargo record of the trailer, also for later logins. The player ends this by hitching the trailer to anything, hitching another trailer to the truck, or driving the truck away without it. The cargo record is only used to reload cargo still loose in the same server process; after a restart only the game can bring cargo back.

Each login with a saved fleet writes one `fleet resume` line to `production-probe.log`: vehicles restored, AI drivers working, trailers hitched, and what is still pending and why. It appears when resuming ends or the player leaves.

Resuming stops ten minutes after it begins; vehicles not restored stay saved for the next login. If the live account differs from the saved one, that login is neither resumed nor saved. If the same character is connected twice, neither connection is resumed or saved until one leaves.

`resume-all.sh` asks a running server to resume all online players and prints the reply. Run it on the server host with the data directory as its argument (needs `flock` and `python`):

```sh
dedicated/resume-all.sh <game-root>/mtmod/data/rafal.production-export
```

## Finding where AI trucks get stuck

The `stuck_log` feature records where and in what state AI company trucks stop making progress. It only observes: it reads the game and writes a file, and never moves, repairs or steers anything.

Turn it on in the server profile, the settings file that `mtpm` uses. Then stop the server, run `mtpm install --file server.toml` and start it again. The `config` table is optional; these are the defaults.

```toml
[dependencies."rafal.production-export".features]
stuck_log = true

[dependencies."rafal.production-export".config.stuck_log]
interval_seconds = 3
window_seconds = 45
radius_m = 3
```

The file is `stuck-events.tsv` in the [data directory](#data-directory). A truck is stuck when it has a route and stayed within `radius_m` for `window_seconds`. That writes one `stuck` line. One `recovered` line with the same `event` follows when the truck is more than `radius_m` away from that place, or is no longer driven by the AI. A server stop leaves events without a `recovered` line. A `heartbeat` line comes at the start and every ten minutes, so a file with only heartbeats means that nothing got stuck. Buses are ignored.

The first line names the columns. A column that does not apply, or that this game build does not provide, is empty; `production-probe.log` names each value that could not be read once. Positions are in game units, centimetres.

| Column | Content |
| --- | --- |
| `record` | `stuck`, `recovered` or `heartbeat`. |
| `time` | Unix time in seconds. |
| `event` | Id shared by a `stuck` line and its `recovered` line. |
| `duration_s`, `reason`, `moved_m` | `recovered` only: seconds since the `stuck` line, `moved` or `gone`, and metres from the place. A large `moved_m` suggests that the game or a player moved the truck. With `gone`, the other values are the last ones seen. |
| `vehicle`, `class` | `ai:<company>:<vehicle>` as in `drivers-*.tsv`, and the vehicle class. |
| `x`, `y`, `z`, `heading` | Position, and yaw in degrees. |
| `speed_kmh`, `throttle`, `brake`, `steer` | Speed, and the control inputs as the game stores them. |
| `state` | Raw company vehicle state. According to community type dumps: 0 spawnable, 1 idle, 2 on route, 3 stuck, 4 problem, 5 in use. |
| `route`, `route_point` | Name of the route and index of the current point. |
| `destination_m` | Metres to the truck's current destination. |
| `lod` | Raw vehicle level of detail. |
| `movement_owner` | `1` if a player's connection owns the truck's movement, else `0`. |
| `player_m` | Metres to the nearest player, empty if there is none. |
| `trailers` | `id,class,x,y,z,heading,angle` for each trailer, separated by `;`. The angle, in degrees, is to the vehicle in front, 0 when straight. |
| `path` | `stuck` only: `-seconds:x,y,z` one window, two thirds and one third of a window earlier, separated by `;`. |
| `frame_ms` | `stuck` and `heartbeat`: length of the current server frame. |
| `trucks`, `stuck`, `no_route` | `heartbeat` only: AI vehicles observed, those stuck now, and those without a route, which are never reported as stuck. |

No state for loading, unloading or waiting is known, so a truck that takes longer than the window at a dock is logged too. Those lines should have a small `destination_m`. This lists the 25 m squares with the most events more than 50 m from the destination: the count, then x and y of the square's corner.

```sh
cd <game-root>/mtmod/data/rafal.production-export
awk -F'\t' '$1 == "stuck" && ($20 == "" || $20 > 50) {n[int($9/2500+1e4)-1e4 " " int($10/2500+1e4)-1e4]++}
  END {for (k in n) {split(k, c, " "); print n[k], c[1]*2500, c[2]*2500}}' stuck-events.tsv | sort -rn | head
```

## Cargo HTTP service

`cargo-api/` is an optional read-only HTTP service, separate from the mod package, that turns the exported files into JSON for [Market API](../market-api/README.md). Run it from a checkout of the release tag with Python 3.11+:

```sh
MT_CARGO_DATA_DIR=<game-root>/mtmod/data/rafal.production-export python3 dedicated/cargo-api/cargo_http.py
```

It listens on `127.0.0.1:8000`. `MT_CARGO_BIND` changes the address; there is no authentication, so expose it only to Market. `MT_CARGO_DATA_DIR` is required and names the mod's data directory `<game-root>/mtmod/data/<mod-id>` as the service sees it; the service only reads it. `/cargo/sites` also needs the game's `/config/DedicatedServerConfig.json` and Web API at `MT_WEB_API_URL`. Failed or stale telemetry returns 503.

## Development

Federation bundles `mod/ProductionExport/` as it is; there is no build step. The [Release dedicated mod](../.github/workflows/mod.yml) workflow runs the tests and passes that directory to Federation's [reusable workflow](https://github.com/rafal-zelek/motortown-mod-federation/blob/main/docs/github-actions.md). It is independent of the Companion [Build and release](../.github/workflows/manual.yml) workflow. Only the repository owner can run it, on `main`:

```sh
gh workflow run mod.yml --ref main -f channel=snapshot
gh workflow run mod.yml --ref main -f channel=rc -f tag=v0.1.0-rc.1
gh workflow run mod.yml --ref main -f channel=stable -f tag=v0.1.0 -f promote-from=v0.1.0-rc.1
```

| Channel | Result | Package version |
| --- | --- | --- |
| `snapshot` | Signed workflow artifact `mtmod-federation-<commit>`, nothing published | `1.0.0-snapshot.g<commit>` |
| `rc` | GitHub prerelease `v0.Y.Z-rc.N` with `mtmod-federation.zip` | `1.0.0-rc.N` |
| `stable` | GitHub release `v0.Y.Z` with the promoted candidate, not rebuilt | `1.0.0` |

The examples assume `[mod] version = "1.0.0"` in `creator-release.toml`. The workflow creates the release and its tag; do not create them beforehand. The tag numbers the mod's release line, not the package version: Federation requires `vX.Y.Z`, and major 0 keeps these tags apart from the application's. Keep one `v0.Y.Z` for one `[mod]` version and raise `N` for each further candidate. When the mod changes after a stable release, raise `[mod] version` and use the next `v0.Y.Z`.

Run the offline tests from the repository root. They use Lua test doubles, not the game:

```sh
uv run --no-project --with lupa==2.9 python dedicated/tests/verify.py
```
