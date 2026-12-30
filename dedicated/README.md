# Dedicated server mods

Four server-side Lua mods for Motor Town dedicated servers. Install only the ones you want: each works without the others and has its own data folder, log and settings.

| Mod | What it does | Settings |
| --- | --- | --- |
| **Market Feed**<br>`rafal.market-feed` | Writes production, orders, company deliveries, driver positions and cargo rewards to files. The [Cargo HTTP service](#cargo-http-service) serves them to [Market API](../market-api/README.md). | none |
| **Fleet Repair**<br>`rafal.fleet-repair` | Requests maintenance, billed by the game, for AI company vehicles in low condition while the company's owner is online. | `threshold` |
| **Fleet Resume**<br>`rafal.fleet-resume` | Saves player fleets and restores them after a restart: trailers, hitches and AI drivers. | `checkpoint_interval` |
| **Stuck Log**<br>`rafal.stuck-log` | Logs where AI trucks get stuck. Only observes. | `interval_seconds`, `window_seconds`, `radius_m` |

They are distributed only through [MotorTown Mod Federation](https://github.com/rafal-zelek/motortown-mod-federation), whose host loads them and supplies their settings.

## Install

The released version is `1.1.0`, in [v0.2.0](https://github.com/rafal-zelek/motortown-companion/releases/tag/v0.2.0). The `init`, `add`, `install` and `remove` commands on this page were run against its candidate `1.1.0-rc.2` on macOS, in a stand-in server folder (`mtpm` built from Federation `main`), not on a running server.

Get `mtpm` as described in Mod Federation's [Install a mod on a server](https://github.com/rafal-zelek/motortown-mod-federation/blob/main/README.md#install-a-mod-on-a-server). With the server stopped, in the folder that contains `MotorTown/`, create the server profile (here `server.toml`) and add each mod you want:

```sh
mtpm init --file server.toml
mtpm add https://github.com/rafal-zelek/motortown-companion/rafal.market-feed@1.1.0 --file server.toml
mtpm add https://github.com/rafal-zelek/motortown-companion/rafal.fleet-repair@1.1.0 --file server.toml --config threshold=0.2
mtpm add https://github.com/rafal-zelek/motortown-companion/rafal.fleet-resume@1.1.0 --file server.toml
mtpm add https://github.com/rafal-zelek/motortown-companion/rafal.stuck-log@1.1.0 --file server.toml
```

The version after `@` is the version of the mods, not a GitHub tag. `@latest` skips candidates. `mtpm` finds the release that carries the version and checks that GitHub attests it was built from this repository; there is no key to fetch.

After the first start (not verified in a game) each mod's log in its [data folder](#data-folders) has a new `start` line and no `not started` line. Market Feed also writes `production-*.tsv`.

To remove a mod, run `mtpm remove <id> --file server.toml`. Its data folder stays.

## Settings

Set them with `--config` as above, or in the profile, followed by `mtpm install --file server.toml`. Changes take effect on restart.

```toml
[dependencies."rafal.fleet-repair".config]
threshold = 0.2
```

| Mod | Setting | Default | Meaning |
| --- | --- | --- | --- |
| Fleet Repair | `threshold` | `0.10` | Remaining condition, 0 to 1, at or below which a vehicle is repaired. |
| Fleet Resume | `checkpoint_interval` | `5` | Whole seconds between fleet samples, 5 to 300. |
| Stuck Log | `interval_seconds` | `3` | Whole seconds between truck samples, 1 to 60. |
| Stuck Log | `window_seconds` | `45` | Whole seconds without progress that make a truck stuck, 10 to 600 and at least three intervals. |
| Stuck Log | `radius_m` | `3` | Metres within which a truck counts as not moving, 0.5 to 50. |

[`creator-release.toml`](../creator-release.toml) defines them. A value that a mod cannot use leaves that mod inactive; its log says why.

## Data folders

Each mod keeps its files directly in `<game-root>/mtmod/data/<id>/`. `mtpm` creates the folder. A mod cannot create folders, so it must exist and be writable by the game process. If it is missing or read-only the mod keeps running and reports the failed writes, but its data is not saved.

**Never create, restore or mount a data folder while the game is running.** Stop the server first. Fleet Resume checks its files before each write and merges checkpoints that appear late, but stopping the server first is still the safe way.

| Folder | File | Content |
| --- | --- | --- |
| `rafal.market-feed` | `production-0.tsv`, `production-1.tsv` | Delivery site production, written alternately. |
| | `shipping-0.tsv`, `shipping-1.tsv` | Delivery orders and company receipts, written alternately. |
| | `drivers-0.tsv`, `drivers-1.tsv` | Player and AI vehicle positions and loads, written alternately. |
| | `cargo-rewards.tsv` | Player cargo reward amounts. |
| | `market-feed.log` | Log. |
| `rafal.fleet-repair` | `fleet-repair.log` | Log, with every requested and completed repair. |
| `rafal.fleet-resume` | `fleet-<world>-<player>-0`, `-1`, `-slow` (and `.tmp` while writing) | Fleet checkpoints. Keep these across updates. |
| | `resume-request`, `resume-<token>`, `resume.tmp`, `admin.lock` | [Resume request](#fleet-resume) of the operator and its reply. |
| | `write-test` | Created and removed at startup and when no checkpoint is found for a player. |
| | `fleet-resume.log` | Log. |
| `rafal.stuck-log` | `stuck-events.tsv` | [Stuck AI trucks](#stuck-log). |
| | `stuck-log.log` | Log. |

Logs, `cargo-rewards.tsv` and `stuck-events.tsv` are rotated at 512 KiB; the older part is `<file>.previous`.

Checkpoints and driver positions are player data. Limit the folders to the account that runs the game and the tools you trust, and let only one server write to them.

## Fleet Resume

The mod saves fleets from inside the game process. Each player's fleet is sampled every `checkpoint_interval` seconds and written only when it changed. A killed or stopped server resumes from the last sample, so up to one interval of changes can be lost. Data is handed to the operating system without an fsync; a power or kernel failure can lose more, usually no more than about ten minutes, thanks to the slow copy.

Two recent generations and a slow copy, refreshed about every ten minutes, are kept per character and world. The slow copy is used only when both recent files are missing or damaged. If nothing usable is left, or a recent file uses another format version, the mod logs it once, leaves the files alone and neither saves nor resumes that player. Move the named files away to start over.

Resuming requires the platform account behind the live controller, read from the player's own company or from a vehicle of that character which the controller is using. Without it, or when sources disagree, nothing is requested and the saved fleet is kept. A player without a company may therefore have to use one of their own vehicles before missing trailers return.

A trailer that was saved hitched is hitched again when it and its truck both return loose within 25 m of each other. This is requested once per login. For a truck whose AI driver the game already started, the mod asks as early as possible and only while the truck is nearly standing; it cannot stop a truck that has left and never moves a trailer to it. If the mod itself hands a truck back to its AI driver, it first waits up to two minutes for the trailer and logs `starts without trailer` if that time runs out.

Until the hitch has been seen once, the checkpoint keeps the saved truck and cargo record of the trailer, also for later logins. The player ends this by hitching the trailer to anything, hitching another trailer to the truck, or driving the truck away without it. The cargo record is only used to reload cargo still loose in the same server process; after a restart only the game can bring cargo back.

Each login with a saved fleet writes one `fleet resume` line to `fleet-resume.log`: vehicles restored, AI drivers working, trailers hitched, and what is still pending and why. It appears when resuming ends or the player leaves.

Resuming stops ten minutes after it begins; vehicles not restored stay saved for the next login. If the live account differs from the saved one, that login is neither resumed nor saved. If the same character is connected twice, neither connection is resumed or saved until one leaves.

`resume-all.sh` asks a running server to resume all online players and prints the reply. Run it on the server host as the user that runs the game, with the mod's data folder as its argument (needs `flock` and `python`; run only with stand-ins for these and the game). It refuses a folder of another user, and symbolic links in place of the folder or its files:

```sh
dedicated/resume-all.sh <game-root>/mtmod/data/rafal.fleet-resume
```

## Stuck Log

Records where and in what state AI company trucks stop making progress. It only observes: it reads the game and writes a file, and never moves, repairs or steers anything.

The file is `stuck-events.tsv`. A truck is stuck when it has a route and stayed within `radius_m` for `window_seconds`. That writes one `stuck` line. One `recovered` line with the same `event` follows when the truck is more than `radius_m` away from that place, or is no longer driven by the AI. A server stop leaves events without a `recovered` line. A `heartbeat` line comes at the start and every ten minutes, so a file with only heartbeats means that nothing got stuck. Buses are ignored.

The first line names the columns. A column that does not apply, or that this game build does not provide, is empty; `stuck-log.log` names each value that could not be read once. Positions are in game units, centimetres.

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
cd <game-root>/mtmod/data/rafal.stuck-log
awk -F'\t' '$1 == "stuck" && ($20 == "" || $20 > 50) {n[int($9/2500+1e4)-1e4 " " int($10/2500+1e4)-1e4]++}
  END {for (k in n) {split(k, c, " "); print n[k], c[1]*2500, c[2]*2500}}' stuck-events.tsv | sort -rn | head
```

## Cargo HTTP service

`cargo-api/` is an optional read-only HTTP service, separate from the mods, that turns the files of Market Feed into JSON for [Market API](../market-api/README.md). It reads no other mod's folder. Run it from a checkout of the release tag with Python 3.11+:

```sh
MT_CARGO_DATA_DIR=<game-root>/mtmod/data/rafal.market-feed python3 dedicated/cargo-api/cargo_http.py
```

It listens on `127.0.0.1:8000`. `MT_CARGO_BIND` changes the address; there is no authentication, so expose it only to Market. `MT_CARGO_DATA_DIR` is required. `/cargo/sites` also needs the game's `/config/DedicatedServerConfig.json` and Web API at `MT_WEB_API_URL` (not verified). Failed or stale telemetry returns 503.

## Development

Each mod is a folder in `mod/`, named by its id. `mod/shared/` holds the helpers that several of them use. A mod can load only its own files, so `mod/stage.sh` copies the helpers into each mod that needs them; `../mod/build.sh` runs it for a release. All mods of this repository, also the client mod, are [released together](../docs/split-releases.md#releasing-the-mods): one version, one tag and one release.

Run the offline tests from the repository root. They stage the mods, then run each one alone and all together with Lua test doubles, not the game:

```sh
uv run --no-project --with lupa==2.9 python dedicated/tests/verify.py
```
