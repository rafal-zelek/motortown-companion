# MotorTown Companion

[GitHub Releases](https://github.com/rafal-zelek/motortown-companion/releases)

**Second-screen GPS for [Motor Town: Behind The Wheel](https://store.steampowered.com/app/1369670/Motor_Town_Behind_The_Wheel/).** Drive with the HUD off and follow your route on a phone, tablet or second monitor.

Motor Town is an open-world driving simulator. You can haul freight, drive taxis and buses, tow vehicles or run a transport company.

![Jeju route overview with a 23 km drive to Gwangjin](docs/screenshots/overview.png)

## Features

- **Live GPS** · Position, heading, speed and road speed limits from official UDP telemetry and the road graph.
- **Navigation** · Local routing, automatic rerouting, ETA, turns, U-turns and suggested lanes.
- **Map** · Tilted driving view, speed-based zoom, 2D exploration and full-route overview.
- **Places** · Search, grouped icons, category filters and dropped pins.
- **Cargo** · Find pickup and delivery points by exports, accepted goods and estimated storage type.
- **Mods** · Install client mods from GitHub, among them Companion's own GPS Integration for waypoints in the game.
- **One Windows executable** · Windows x64 with an embedded map and web app.

| Lane guidance | Delivery details | Pickup filter |
| :---: | :---: | :---: |
| ![Left lane suggested for a turn in 85 metres](docs/screenshots/drive.png) | ![Goods produced and accepted at BurgerJoint Jeju](docs/screenshots/place.png) | ![Small-package pickup profile in cargo filters](docs/screenshots/cargo.png) |

*Screenshots use simulated telemetry and a route calculated by Companion.*

## Quick start

1. Run `MotorTownCompanion.exe` on your Windows gaming PC. For waypoints in the game, close the game and install **GPS Integration** under **Mods**. Start Motor Town yourself. Keep the launcher open or minimized.
2. In Motor Town, enable **Telemetry Output → Motor Town v1**. Use UDP port `33330` and the receiver’s IPv4 address (`127.0.0.1` on the same PC).
3. Take the driver’s seat. For a phone, join the same LAN and scan the QR code on the launcher home screen.
4. Search or tap the map → **Set destination**. Drag or pinch to explore. Tap **Drive** to resume guidance.

**Trusted LAN only.** HTTP listens on all IPv4 interfaces on port `33331`. Anyone with access can see your position and set or clear the destination, including the waypoint in your game. HTTP and UDP are unencrypted. Keep ports 33330 and 33331 private. Open the map by IP address: other host names are rejected. Settings, mods and Market profiles use a separate listener on `127.0.0.1` that only the launcher window can access.

## Market and dedicated servers

| Component | What it provides | Operator guide |
| --- | --- | --- |
| Companion | Windows GPS and the same Vue map as a static website. Open **Market** for the cargo network. The map and cargo catalog are available offline. | [Server profiles and release files](docs/split-releases.md) |
| Market API | Public read API over the operator’s official Motor Town Web API, plus a SQLite history collector that runs with the browser closed. | [Run Market API](market-api/README.md) |
| Market Feed, Fleet Repair, Fleet Resume, Stuck Log (dedicated server mods) | Production and vehicle telemetry, company vehicle repair, fleet recovery and a log of stuck AI trucks. Install the ones you want with `mtpm` from MotorTown Mod Federation. | [Pick the server mods](dedicated/README.md) |

Keep the game API key on the Market host. To serve the website and Market together on Kubernetes, use the [operator deployment guide](deploy/k3s/market/README.md).

## Build and update security

- **Build access.** Only the repository owner can start the [build and release workflow](.github/workflows/manual.yml) on `main`. Pull requests cannot trigger it. Actions are pinned to commit SHAs.
- **VirusTotal.** Publication requires a completed scan for the exact EXE hash. Suspicious or malicious findings block publication, with one [explicit exception](.github/scripts/verdict.jq) for the reviewed Bkav and Symantec findings on one specific binary. The maintainer must opt in for each publication. A false positive has not been confirmed. Failed scans can still produce test artifacts marked with a warning.
- **Same binary.** Candidate and stable tags pin the EXE checksum file and the complete distribution manifest. Promotion verifies every artifact and rescans the original EXE. See [server profiles and split releases](docs/split-releases.md).
- **Signed updates.** After you approve an update, the launcher verifies the Ed25519 signature over the version and `SHA256SUMS`, then checks the downloaded EXE against that manifest. This signature is separate from Windows Authenticode.
- **Mods.** Nothing is installed until you ask. [Mod Federation](https://github.com/rafal-zelek/motortown-mod-federation) checks GitHub's attestation of each release, shows its VirusTotal result and downloads UE4SS with a fixed SHA-256. A release without a valid attestation cannot be installed.
- **Revocation.** The launcher checks a [separately signed policy](updates/README.md) before and after downloading the EXE. Retired keys, blocked hashes, expired policies and revisions older than the last verified one stop installation. Existing copies keep running.

**Check a manual download** in PowerShell from the download folder. Compare the result with the EXE entry in `SHA256SUMS` from the same release. This checks file integrity only.

```powershell
Get-FileHash .\MotorTownCompanion.exe -Algorithm SHA256
```

## Scope

- Companion follows your local navigation automatically while Motor Town is running on the PC (Steam builds 27589408 and 27623177). The autopilot target takes priority while it drives.
- **Set in game** replaces your personal waypoint from any connected map, in singleplayer or multiplayer. It needs the GPS Integration mod. Sit in the driver’s seat with telemetry enabled.
- Toggle the overlay from the launcher. Remove GPS Integration under **Mods**. Closing the window exits Companion. [Mods and signed updates](docs/phone-integration.md).
- Lane recommendations follow the route. Vehicle lane detection is unavailable.
- Cargo filters use recipes and demand. Check live jobs and vehicle capacity in the game.

[Release notes](RELEASE_NOTES.md) · [Third-party notices](THIRD_PARTY.txt)

<details>
<summary>Development and data</summary>

- Requires Go 1.27.5+, Node 24, npm, uv, Python 3, a C++ compiler, Bash and sha256sum.
- `./dev.sh` starts Vite on port 5180 with a synthetic 60 Hz driver on UDP 33340. The mock follows a fixed path and updates navigation fields in the official v1.2 sample.
- `cd frontend && npm run storybook` opens component examples on port 6006. `npm test` checks the Market and Mods logic.
- `cd frontend && npm run demo` serves the Market with a made-up server to other devices on port 5181. Every build also has it at `/?market&demo`.
- `./build.sh` compiles the GPS mod and the frontend, runs tests and builds `dist/MotorTownCompanion.exe` for Windows x64.
- To work on the Mods screen without the game, pass `-game <folder>` with a file `MotorTown/Binaries/Win64/MotorTown-Win64-Shipping.exe`. The Windows launcher has no such flag. The screen itself belongs to [Federation](https://github.com/rafal-zelek/motortown-mod-federation/blob/main/docs/client-api.md#embedding-the-mods-screen).
- After changing Go modules, run `python3 scripts/go_licenses.py`.
- For the smoke test, build the frontend first, then run `go build -o dist/companion ./cmd/companion`, `go build -o dist/mock ./cmd/mock` and `uv run --with playwright python tests/smoke.py` with Chrome installed. With Companion running, `tests/dismiss.py` and `tests/map_ui.py` take its URL and also check WebKit.
- In the Windows launcher, use **Settings → Connection → Save settings** for UDP and game GPS. Use **Settings → Shortcuts** for controller, keyboard and wheel bindings. Settings persist under `MotorTownCompanion` in the user config directory.
- Jeju roads and game POIs come from Steam build 27589408. Terrain and additional places derive from AMC 721a.

</details>

## Manual E2E

1. Run **Build and release** on main. Choose **Build** for a test artifact or **Pre-release** for a public RC.
2. On Windows x64 verify the EXE checksum. Install GPS Integration under **Mods**, then start Motor Town.
3. Check telemetry, reconnect, controller focus, local routing and waypoint replacement in singleplayer and multiplayer.
4. While the game runs, try to remove the mod: Companion must ask you to close the game. Close it and choose **Continue**. Setting a waypoint must then say that the mod is not installed.

## Maintainer release

- Set `CI_RUNNER`, `VT_API_KEY` and the Ed25519 PEM secret `COMPANION_UPDATE_KEY`. The Linux runner needs GitHub CLI, jq, curl, unzip, Python venv and Playwright system dependencies.
- Set the separate Ed25519 PEM secret `COMPANION_POLICY_KEY` for [automatic renewal and revocation](updates/README.md). The renewal job requires OpenSSL 3.
- The mods are released apart from the application; see [Releasing the mods](#releasing-the-mods).
- Update the base version in the frontend package and lockfile, and add its heading in `RELEASE_NOTES.md`.
- **Build** submits the Windows EXE to standard VirusTotal for reporting. Artifacts remain downloadable if scanning fails, with a warning. Treat the upload as shared.
- **Pre-release** publishes all three components and their versioned hash manifest after the Windows scan and browser tests pass.
- **Release** verifies the EXE against the manifest pinned to the tested RC tag, rescans the file, signs its version and checksum and promotes it without rebuilding.
- **Release with known issue** only accepts the reviewed Bkav `W32.Malware.B29D261D` and Symantec `ML.Attribute.HighConfidence` findings for the pinned 1.0.0 EXE hash. Select it separately for each publication. Other findings block publication.

## Releasing the mods

[`creator-release.toml`](creator-release.toml) holds all mods: the [dedicated server mods](dedicated/README.md) `rafal.market-feed`, `rafal.fleet-repair`, `rafal.fleet-resume` and `rafal.stuck-log`, and GPS Integration (`rafal.gps-integration`, game client). They share one version, one tag and one `mtmod-federation.zip`. Mod tags are `v0.Y.Z`, application tags `v1.0.0` and up. The tag numbers the release line, so it differs from the mods' version.

For a new release raise `version` in the recipe, then update the catalog that launchers read, with the tag the release will get, and commit both:

```sh
mtmod catalog --tag v0.2.0
```

Only the repository owner can run the [workflow](.github/workflows/mods.yml), on `main`:

```sh
gh workflow run mods.yml --ref main -f channel=snapshot
gh workflow run mods.yml --ref main -f channel=rc -f tag=v0.2.0-rc.1
gh workflow run mods.yml --ref main -f channel=stable -f tag=v0.2.0 -f promote-from=v0.2.0-rc.1
```

| Channel | Result | Version of the mods |
| --- | --- | --- |
| `snapshot` | Attested workflow artifact, nothing published | `1.1.0-snapshot.g<commit>` |
| `rc` | GitHub prerelease `v0.Y.Z-rc.N` with `mtmod-federation.zip` | `1.1.0-rc.N` |
| `stable` | GitHub release `v0.Y.Z` with the promoted candidate, not rebuilt | `1.1.0` |

The workflow creates the release and its tag; do not create them beforehand. It needs no key: GitHub attests each release. `VT_API_KEY` makes it upload the mod packages to VirusTotal, which is public.

To build the release input and test it locally, run `bash mod/build.sh` and `uv run mod/tests/offline.py`.

## License

Companion’s original code and documentation are licensed under the [MIT License](LICENSE).

The MIT license excludes game and AMC data, including derived maps, road networks, POIs, the telemetry sample and game imagery. Check redistribution rights separately. See [third-party notices](THIRD_PARTY.txt) for bundled dependencies.
