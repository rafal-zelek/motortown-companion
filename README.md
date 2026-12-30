# MotorTown Companion

A second-screen GPS for [Motor Town: Behind The Wheel](https://store.steampowered.com/app/1369670/Motor_Town_Behind_The_Wheel/). A Windows x64 app reads the game's UDP telemetry, routes on a road graph of Jeju and serves the map to phones, tablets and monitors on your LAN. It also installs client mods, and with an operator's Market API it shows the cargo economy of a server.

![Jeju route overview with a drive to Gwangjin](docs/screenshots/overview.png)

| Lane guidance | Delivery details | Pickup filter |
| :---: | :---: | :---: |
| ![Left lane suggested for a turn in 75 metres](docs/screenshots/drive.png) | ![Goods produced and accepted at BurgerJoint Jeju](docs/screenshots/place.png) | ![Small-package pickup profile in cargo filters](docs/screenshots/cargo.png) |

*Screenshots: the app built from `main`, run on macOS with simulated telemetry.*

## Current state (30 December 2026)

- **App:** no stable release. The only published EXE, [v1.0.0-rc.1](https://github.com/rafal-zelek/motortown-companion/releases/tag/v1.0.0-rc.1), is older than this README: it has no Mods screen and has its own game-integration installer. For what is described here, [build from source](#build-from-source).
- **Mods:** one candidate, [v0.2.0-rc.1](https://github.com/rafal-zelek/motortown-companion/releases/tag/v0.2.0-rc.1) (mods version `1.1.0-rc.1`). The launcher's catalog points to `v0.2.0`, which is not published, so **Install** on GPS Integration fails with a download error (HTTP 404). [Server operators](dedicated/README.md) can install the candidate by version.

## What you need

- A Windows x64 PC with Motor Town.
- For a phone or tablet: the same trusted LAN and a browser.
- For waypoints in the game: the GPS Integration mod, Steam build 27589408 or 27623177.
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

It cannot be installed from the launcher yet, see [Current state](#current-state-30-december-2026). Local navigation works without it. Lane suggestions follow the route, not your detected lane. Cargo filters show possible loads, not live jobs.

## Market

Open **Market** on the map and set the server under **Settings → Market** in the launcher ([profiles](docs/split-releases.md#choose-the-game-server)). The static cargo graph works offline. Live data needs:

1. [Market API](market-api/README.md) with the game server's Web API key. That alone gives official points, stock and orders.
2. For production, shipping and vehicle telemetry: the [Companion Server mod](dedicated/README.md) on the dedicated server and its [Cargo HTTP service](dedicated/README.md#cargo-http-service).

The website can also be [hosted statically](docs/companion-web.md) or [deployed with Market on Kubernetes](deploy/k3s/market/README.md) (in Polish).

## Dedicated server operators

[dedicated/README.md](dedicated/README.md): **Companion Server** (`rafal.companion-server`) exports telemetry, can repair company vehicles, restore fleets after a restart and log stuck AI trucks.

## Build from source

Needs Go 1.27.5+, Node 24+, npm, uv, Python 3, a C++ compiler, Bash and `sha256sum`. Run on macOS:

```sh
./build.sh
```

It builds the mods and the frontend, runs tests and cross-compiles `dist/MotorTownCompanion.exe`.

- `./dev.sh`: Companion with a simulated driver and Vite on port 5180. It prints the launcher URL.
- `cd frontend && npm run storybook`: components on port 6006. `npm test` there runs the Mods tests.
- Mods screen without the game: build `go build -o dist/companion ./cmd/companion` and pass `-game <folder>` holding `MotorTown/Binaries/Win64/MotorTown-Win64-Shipping.exe`. `-github <address>` points it at a stand-in for GitHub.
- Browser tests, with Chrome installed: `go build -o dist/mock ./cmd/mock`, then `uv run --with playwright python tests/smoke.py`. With Companion running, `tests/dismiss.py` and `tests/map_ui.py` take its URL.
- After changing Go modules: `python3 scripts/go_licenses.py`.

Jeju roads and game POIs come from Steam build 27589408. Terrain and additional places derive from AMC 721a.

## Releases and trust

[Release and maintenance procedures](docs/split-releases.md).

| | App (`v1.0.0` and up) | Mods (`v0.Y.Z`) |
| --- | --- | --- |
| Workflow | [`manual.yml`](.github/workflows/manual.yml) | [`mods.yml`](.github/workflows/mods.yml) |
| Proof of origin | Ed25519 signature over the version and `SHA256SUMS`, on stable releases | GitHub attestation, checked at install |
| VirusTotal | publication requires a completed scan; findings block it, except the [one reviewed rc.1 file](.github/scripts/verdict.jq) | result attached; you decide |

- Only the repository owner can start either release workflow, on `main`.
- GitHub's and other actions are pinned by commit SHA. The reusable Federation release workflow is referenced by tag (`v0.0.1-rc.9`), as is the Federation checkout in `mods-ci.yml`.
- The launcher updates only after you approve. It checks a [signed policy](updates/README.md) that can retire keys and block hashes; existing copies keep running.
- To check a manual download, compare `Get-FileHash .\MotorTownCompanion.exe -Algorithm SHA256` in PowerShell with `SHA256SUMS` of the same release (command not run here).

## Not verified

Nothing below was run for this README:

- the Windows EXE: window, overlay, QR code, single instance, error message box, SmartScreen, self-update;
- the game: telemetry, route following, waypoints, gamepad blocking, both mods;
- Market against a real Web API; the container images;
- the release workflows.

[Release notes](RELEASE_NOTES.md) · [Third-party notices](THIRD_PARTY.txt) · [Mods API](docs/mods-api.md)

## License

Companion's original code and documentation are licensed under the [MIT License](LICENSE).

The MIT license excludes game and AMC data, including derived maps, road networks, POIs, the telemetry sample and game imagery. Check redistribution rights separately. See [third-party notices](THIRD_PARTY.txt) for bundled dependencies.
