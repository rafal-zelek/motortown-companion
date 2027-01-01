# MotorTown Companion

A second-screen GPS for [Motor Town: Behind The Wheel](https://store.steampowered.com/app/1369670/Motor_Town_Behind_The_Wheel/). A Windows x64 app reads the game's UDP telemetry, routes on a road graph of Jeju and serves the map to phones, tablets and monitors on your LAN. It also installs client mods, and with an operator's Market API it shows what is worth hauling on a dedicated server.

![Jeju route overview with a drive to Gwangjin](docs/screenshots/overview.png)

| Lane guidance | Delivery details | Pickup filter |
| :---: | :---: | :---: |
| ![Left lane suggested for a turn in 85 metres](docs/screenshots/drive.png) | ![Goods produced and accepted at BurgerJoint Jeju](docs/screenshots/place.png) | ![Small-package pickup profile in cargo filters](docs/screenshots/cargo.png) |

*Screenshots: the app built from `main`, run on macOS with simulated telemetry.*

## Current state (30 December 2026)

- **App:** no stable release. The only published EXE, [v1.0.0-rc.1](https://github.com/rafal-zelek/motortown-companion/releases/tag/v1.0.0-rc.1), is older than this README: it has no Mods screen and has its own game-integration installer. For what is described here, [build from source](#build-from-source).
- **Mods:** [v0.2.0](https://github.com/rafal-zelek/motortown-companion/releases/tag/v0.2.0) (five mods, version `1.1.0`). The launcher built from source installed, repaired and removed GPS Integration from it on macOS, in a stand-in game folder, not in the game. [Server operators](dedicated/README.md) install the others by version.

## What you need

- A Windows x64 PC with Motor Town.
- For a phone or tablet: the same trusted LAN and a browser.
- For waypoints in the game: the GPS Integration mod. It finds the four game functions it calls by their code, so it works on any build of the game where these are unchanged. Tested on Steam builds 27589408, 27623177 and 27713750.
- For Market: a [Market API](market-api/README.md) run by you or your server's operator.

## Install and first run

1. Run `MotorTownCompanion.exe`. Keep it open or minimized; closing the window exits.
2. In Motor Town, enable **Telemetry Output → Motor Town v1**, UDP port `33330`, address `127.0.0.1` if the app runs on the game PC.
3. Take the driver's seat.
4. Search or tap the map → **Set destination**. **Drive** resumes guidance.

**SmartScreen and VirusTotal.** The build has no Authenticode signing step, so expect a SmartScreen warning (not verified). The published rc.1 EXE is flagged by 3 VirusTotal engines (Bkav, Symantec, CrowdStrike); the [release page](https://github.com/rafal-zelek/motortown-companion/releases/tag/v1.0.0-rc.1) has the details. A false positive has not been confirmed. A build of your own has not been scanned.

Settings, shortcuts and logs (`companion.log`, `crash.log`) are in `%APPDATA%\MotorTownCompanion`. [Launcher details](docs/phone-integration.md).

## Phone on the LAN

Scan the QR code on the launcher home screen, or open `http://<PC address>:33331/`. Host names are rejected; use the IP address.

There is no pairing and no password, and HTTP and UDP are unencrypted. **Anyone who reaches port 33331 sees your position and can set or clear the destination, also the waypoint in your running game.** Keep ports 33330 and 33331 off the internet. Settings, mods and Market profiles are on a separate `127.0.0.1` listener that needs a token held by the launcher window.

## Mods and GPS Integration

![Mods screen with the GPS Integration mod](docs/screenshots/mods.png)

**Mods** lists client mods from GitHub repositories with a [Motor Town Mod Federation](https://github.com/rafal-zelek/motortown-mod-federation) catalog. Add a repository, then install, update, repair or remove each mod with a click, with the game closed. Adding a repository installs nothing. After you click, Federation checks GitHub's attestation of the release (required) and its VirusTotal result (a finding or a missing scan needs your consent).

**GPS Integration** (`rafal.gps-integration`):

- sets your in-game waypoint from Companion's map, replacing the current one;
- makes the game ignore background gamepad input while the in-game phone (Companion's overlay) has focus; some controllers may not be affected;
- does **not** draw Companion's route on the in-game GPS;
- reports to the launcher why a waypoint cannot be set.

Install it with **Install** on the launcher's home page or under **Mods**. Local navigation works without it. Lane suggestions follow the route, not your detected lane. Cargo filters show possible loads, not live jobs.

## Market

![Market Jobs view with demo data](docs/screenshots/market.png)

*Demo data, not a real server.*

**Market** shows the jobs of a dedicated server in three views: **Jobs** (what to haul), **Sites** (factories, their stock and what they wait for) and **Drivers**. Without a server it has no data and offers a demo (`/?market&demo`). Set the server under **Settings → Market** in the launcher ([profiles](docs/split-releases.md#choose-the-game-server)). Live data needs:

1. [Market API](market-api/README.md) with the game server's Web API key. That alone gives jobs and stock.
2. For exact cargo, road distance, payments, recipes, batch progress and company trucks: the [Market Feed mod](dedicated/README.md) on the dedicated server and its [Cargo HTTP service](dedicated/README.md#cargo-http-service).

The website can also be [hosted statically](docs/companion-web.md).

## Dedicated server operators

[dedicated/README.md](dedicated/README.md): four separate mods, install the ones you want. **Market Feed** (data for Market), **Fleet Repair** (company vehicles), **Fleet Resume** (player fleets after a restart), **Stuck Log** (where AI trucks get stuck).

## Build from source

Needs Go 1.27.5+, Node 24+, npm, uv, Python 3, a C++ compiler, Bash and `sha256sum`. Run on macOS:

```sh
./build.sh
```

It builds the mods and the frontend, runs tests and cross-compiles `dist/MotorTownCompanion.exe`.

- `./dev.sh`: Companion with a simulated driver and Vite on port 5180. It prints the launcher URL.
- `cd frontend && npm run storybook`: components on port 6006. `npm test` there runs the unit tests.
- `cd frontend && npm run demo`: the Market with a made-up server on port 5181, reachable from other devices on your network.
- Mods screen without the game: build `go build -o dist/companion ./cmd/companion` and pass `-game <folder>` holding `MotorTown/Binaries/Win64/MotorTown-Win64-Shipping.exe`. The screen is [Federation's](https://github.com/rafal-zelek/motortown-mod-federation/blob/main/docs/client-api.md#embedding-the-mods-screen); change it there.
- Browser tests, with Chrome installed: `go build -o dist/mock ./cmd/mock`, then `uv run --with playwright python tests/smoke.py`. With Companion running, `tests/dismiss.py` and `tests/map_ui.py` take its URL.
- After changing Go modules: `python3 scripts/go_licenses.py`.

Jeju roads and game POIs come from Steam build 27589408. Terrain and additional places derive from AMC 721a.

## Releases and trust

[Release and maintenance procedures](docs/split-releases.md).

| | App (`v1.0.0` and up) | Mods (`v0.Y.Z`) |
| --- | --- | --- |
| Workflow | [`manual.yml`](.github/workflows/manual.yml), then [`publish.yml`](.github/workflows/publish.yml) | [`mods.yml`](.github/workflows/mods.yml) |
| Proof of origin | GitHub attestation, checked at self-update | GitHub attestation, checked at install |
| VirusTotal | publication requires a completed scan; findings block it, except the [one reviewed rc.1 file](.github/scripts/verdict.jq) | result attached; you decide |

- Only the repository owner can start either release workflow, on `main`. `manual.yml` starts `publish.yml` at the release tag.
- GitHub's and other actions are pinned by commit SHA. The reusable Federation release workflow is referenced by tag (`v0.0.1-rc.11`), as is the Federation checkout in `mods-ci.yml`.
- The launcher updates only after you approve. It installs only a newer stable version whose EXE [GitHub attests](docs/split-releases.md#what-the-updater-checks). There is no revocation list.
- To check a manual download, compare `Get-FileHash .\MotorTownCompanion.exe -Algorithm SHA256` in PowerShell with `SHA256SUMS` of the same release, or run `gh attestation verify MotorTownCompanion.exe --repo rafal-zelek/motortown-companion` for releases made by `publish.yml` (neither command was run here).

## Not verified

Nothing below was run for this README:

- the Windows EXE: window, overlay, QR code, single instance, error message box, SmartScreen, self-update;
- the game: telemetry, route following, waypoints, gamepad blocking, any of the mods;
- Market against a real Web API; the container images;
- the release workflows.

[Release notes](RELEASE_NOTES.md) · [Third-party notices](THIRD_PARTY.txt) · [Mods API](https://github.com/rafal-zelek/motortown-mod-federation/blob/main/docs/mods-api.md) (Federation)

## License

Companion's original code and documentation are licensed under the [MIT License](LICENSE).

The MIT license excludes game and AMC data, including derived maps, road networks, POIs, the telemetry sample and game imagery. Check redistribution rights separately. See [third-party notices](THIRD_PARTY.txt) for bundled dependencies.
