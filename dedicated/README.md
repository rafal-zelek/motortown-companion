# Production Export, the dedicated server mod

`rafal.production-export` is a server-side Lua mod for Motor Town dedicated servers. It exports live production, shipping and vehicle data, can repair company vehicles and can restore fleets after a restart. It is distributed only through [MotorTown Mod Federation](https://github.com/rafal-zelek/motortown-mod-federation), whose host loads the mod and supplies its settings.

## Install

Follow [Getting started](https://github.com/rafal-zelek/motortown-mod-federation/blob/main/docs/getting-started.md#server-operator) to set up `mtpm`, the server profile and the publisher keyring. With the server stopped, run:

```sh
mtpm add https://github.com/rafal-zelek/motortown-companion/dedicated@1.0.0 \
  --file server.toml --keyring trusted.json --feature auto_repair=true
```

Replace `1.0.0` with a published version. The keyring of this repository is [`release/federation/keyring.json`](../release/federation/keyring.json); confirm its key through an independent channel as described in [Release trust](https://github.com/rafal-zelek/motortown-mod-federation/blob/main/docs/trust.md). [`policy-authority.pub.pem`](../release/federation/policy-authority.pub.pem) beside it is the public key to pin for later `mtpm trust rotate --authority` updates.

## Settings

[`creator-release.toml`](../creator-release.toml) defines the settings, their defaults and the mod version. Set them with `--feature` and `--config`, or in the server profile. Changes take effect on restart.

| Setting | Default | Effect |
| --- | --- | --- |
| feature `telemetry` | `true` | Writes production, shipping, driver and cargo-reward files. |
| feature `auto_repair` | `false` | Requests maintenance, billed by the game, for AI company vehicles in low condition. Works without `telemetry`. |
| feature `resume` | `false` | Saves player fleets and restores them after a restart. |
| config `auto_repair.threshold` | `0.10` | Remaining condition, 0 to 1, at or below which a vehicle is repaired. |
| config `resume.checkpoint_interval` | `5` | Whole seconds between fleet samples, 5 to 300. |

## Data directory

The mod keeps every runtime file directly in `<game-root>/mtmod/data/rafal.production-export/`, the data directory that Federation supplies. `mtpm` creates it. The mod cannot create directories, so it must exist and be writable by the game process. If it is missing or read-only the mod logs that once per kind of output, keeps running (auto-repair still works) and retries the writes.

| File | Written by | Content |
| --- | --- | --- |
| `production-0.tsv`, `production-1.tsv` | `telemetry` | Delivery site production, written alternately. |
| `shipping-0.tsv`, `shipping-1.tsv` | `telemetry` | Delivery orders and company receipts, written alternately. |
| `drivers-0.tsv`, `drivers-1.tsv` | `telemetry` | Player and AI vehicle positions and loads, written alternately. |
| `cargo-rewards.tsv`, `cargo-rewards.tsv.previous` | `telemetry` | Player cargo reward amounts, rotated at 512 KiB. |
| `fleet-<world>-<player>-0`, `-1` (and `.tmp` while writing) | `resume` | Fleet checkpoints. Keep these across updates. |
| `resume-request`, `resume-<token>`, `resume.tmp`, `admin.lock` | `resume-all.sh` and `resume` | Operator resume request and its reply. |
| `write-test` | `resume` | Created and removed at startup to check that the directory is writable. |
| `production-probe.log`, `production-probe.log.previous` | always | Mod log, rotated at 512 KiB. |

Checkpoints contain player data. Limit the directory to the account that runs the game and the tools you trust with that data, and let only one server write to it.

### Move checkpoints from the former layout

Earlier builds kept checkpoints in a `fleet-checkpoints/` directory under their runtime directory (by default `Z:/runtime` as the game saw it). No tool moves them. To keep saved fleets:

1. Stop the server.
2. Move the `fleet-*` files from the old `fleet-checkpoints/` directory into the data directory, without renaming or editing them. Make sure the game account can write them.
3. Start the server.

Do this before the first start of the new version. A server started without the files records the fleets it sees as new checkpoints.

## Fleet checkpoints

With `resume` enabled the mod saves fleets from inside the game process. Each player's fleet is sampled every `checkpoint_interval` seconds and written only when it changed. A killed or stopped server resumes from the last sample, so up to one interval of changes can be lost. Data is handed to the operating system without an fsync; a power or kernel failure can lose more.

Two generations are kept per character and world. If neither can be read, or a file uses another format version, the mod logs it once, leaves the files alone and neither saves nor resumes that player. Move the named files away to start over.

Resuming requires the platform account behind the live controller, read from the player's own company or from a vehicle of that character which the controller is using. Without it, or when sources disagree, nothing is requested and the saved fleet is kept. A player without a company may therefore have to use one of their own vehicles before missing trailers return.

`resume-all.sh` asks a running server to resume all online players and prints the reply. Run it on the server host with the data directory as its argument (needs `flock` and `python`):

```sh
dedicated/resume-all.sh <game-root>/mtmod/data/rafal.production-export
```

## Cargo HTTP service

`cargo-api/` is an optional read-only HTTP service, separate from the mod package, that turns the exported files into JSON for [Market API](../market-api/README.md). Run it from a checkout of the release tag with Python 3.11+:

```sh
MT_CARGO_DATA_DIR=<game-root>/mtmod/data/rafal.production-export python3 dedicated/cargo-api/cargo_http.py
```

It listens on `127.0.0.1:8000`. `MT_CARGO_BIND` changes the address; there is no authentication, so expose it only to Market. `MT_CARGO_DATA_DIR` is required and names the mod's data directory `<game-root>/mtmod/data/<mod-id>` as the service sees it; the service only reads it. `/cargo/sites` also needs the game's `/config/DedicatedServerConfig.json` and Web API at `MT_WEB_API_URL`. Failed or stale telemetry returns 503.

## Development

Federation bundles `mod/ProductionExport/` as it is; there is no build step. The [Build and release](../.github/workflows/manual.yml) workflow passes that directory to Federation's [reusable workflow](https://github.com/rafal-zelek/motortown-mod-federation/blob/main/docs/github-actions.md), which signs the mod and attaches it to the Companion Release as `mtmod-federation.zip`. When the mod changes, raise `[mod] version` in `creator-release.toml`.

Run the offline tests from the repository root. They use Lua test doubles, not the game:

```sh
uv run --no-project --with lupa==2.9 python dedicated/tests/verify.py
```
