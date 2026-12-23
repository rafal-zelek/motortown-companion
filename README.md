# MotorTown Companion

[GitHub Releases](https://github.com/rafal-zelek/motortown-companion/releases)

**Second-screen GPS for [Motor Town: Behind The Wheel](https://store.steampowered.com/app/1369670/Motor_Town_Behind_The_Wheel/).** Drive with the HUD off and follow your route on a phone, tablet or second monitor.

Motor Town is an open-world driving simulator. You can haul freight, drive taxis and buses, tow vehicles or run a transport company.

![Jeju route overview with a 30 km drive to Jeju](docs/screenshots/overview.png)

## Features

- **Live GPS** · Position, heading, speed and road speed limits from official UDP telemetry and the road graph.
- **Navigation** · Local routing, automatic rerouting, ETA, turns, U-turns and suggested lanes.
- **Map** · Tilted driving view, speed-based zoom, 2D exploration and full-route overview.
- **Places** · Search, grouped icons, category filters and dropped pins.
- **Cargo** · Find pickup and delivery points by exports, accepted goods and estimated storage type.
- **One Windows executable** · Embedded vector map and web app. No game mods or pairing.

| Lane guidance | Delivery details | Pickup filter |
| :---: | :---: | :---: |
| ![Left lane suggested for a turn in 85 metres](docs/screenshots/drive.png) | ![Goods produced and accepted at BurgerJoint Jeju](docs/screenshots/place.png) | ![Small-package pickup profile in cargo filters](docs/screenshots/cargo.png) |

*Screenshots use simulated telemetry and a route calculated by Companion.*

## Quick start

1. Run `MotorTownCompanion.exe` and keep it open.
2. In Motor Town, enable **Telemetry Output → Motor Town v1**. Use UDP port `33330` and the receiver’s IPv4 address (`127.0.0.1` on the same PC).
3. Take the driver’s seat. For a phone, open **Connection** beside search and scan the QR code on the same LAN.
4. Search or tap the map → **Set destination**. Drag or pinch to explore. Tap **Drive** to resume guidance.

**Trusted LAN only.** HTTP listens on all IPv4 interfaces on port `33331`. Anyone with access can see your position and change the route or receiver settings. HTTP and UDP are unencrypted. Use `-http 127.0.0.1:33331` for local access only.

## Scope

- Destinations stay in Companion. Routes can differ from the in-game GPS.
- Lane recommendations follow the route. Vehicle lane detection is unavailable.
- Cargo filters use recipes and demand. Check live jobs and vehicle capacity in the game.

[Release notes](RELEASE_NOTES.md) · [Third-party notices](THIRD_PARTY.txt)

<details>
<summary>Development and data</summary>

- Requires Go 1.27.5+, Node 24 and npm on macOS or Linux.
- `./dev.sh` starts Vite on port 5180 with a synthetic 60 Hz driver on UDP 33340. The mock follows a fixed path and updates navigation fields in the official v1.2 sample.
- `cd frontend && npm run storybook` opens component examples on port 6006.
- `./build.sh` builds the frontend, runs Go tests and creates `dist/MotorTownCompanion.exe` for Windows x64.
- For the smoke test, build the frontend first, then run `go build -o dist/companion ./cmd/companion`, `go build -o dist/mock ./cmd/mock` and `uv run --with playwright python tests/smoke.py` with Chrome installed.
- **Connection** configures the UDP interface, port and sender filter. Settings persist under `MotorTownCompanion` in the user config directory.
- Jeju roads and game POIs come from Steam build 27589408. Terrain and additional places derive from AMC 721a.

</details>

## macOS and Linux

- Download the archive matching your CPU and OS from [Releases](https://github.com/rafal-zelek/motortown-companion/releases). Verify it against `SHA256SUMS`, then extract it.
- Run `./motortown-companion -open=false` on a trusted LAN. Send telemetry to that host on UDP 33330 and open its HTTP port 33331.
- The map shows **Waiting for telemetry** before the first packet. With a destination selected it shows **Waiting for GPS** until telemetry arrives.

## Homebrew

Available after the first successful release. This repository doubles as the tap.

```sh
brew tap rafal-zelek/companion https://github.com/rafal-zelek/motortown-companion.git
brew install rafal-zelek/companion/motortown-companion
motortown-companion -open=false
```

## Docker

After the first public GHCR release, run on Linux x64 or ARM64:

```sh
docker run --rm --name motortown-companion \
  -p 33330:33330/udp -p 33331:33331/tcp \
  --tmpfs /data:uid=65532,gid=65532 \
  ghcr.io/rafal-zelek/motortown-companion:latest
```

Use the **host LAN IP** for game telemetry and open `http://<host-ip>:33331` on your phone. The QR code may show an internal Docker address. Keep UDP bound to `0.0.0.0:33330` inside the container. Settings reset on restart. For persistence, replace the tmpfs with a writable directory mounted at `/data` for UID 65532.

## Maintainer release

- Set the repository variable `CI_RUNNER` and secret `VT_API_KEY`. The Linux runner needs GitHub CLI, jq, curl, unzip, Python venv and Playwright system dependencies.
- Update the frontend package version, lockfile and heading in `RELEASE_NOTES.md`.
- Manually run **Build and release** on `main` as the owner. Every run submits the EXE to standard VirusTotal for analysis. Treat the upload as shared.
- Leave **Publish** off for a seven-day build artifact. Enable it for a tagged GitHub Release of the same verified EXE. The release includes the scanned Windows EXE, macOS and Linux archives for ARM64 and x64, checksums and notices. Only the Windows EXE is sent to VirusTotal.
- **Release with known issue** requires **Publish**. It accepts only the recorded Bkav `W32.Malware.91728103` finding for the pinned 1.0.0 Windows hash. A matching exception adds a warning to the release. All other detections, incomplete analyses and mismatched hashes block publication.
- For 1.0.0, when only workflow, formula, README or LICENSE files changed, the release uses reviewed source `412e55e` to preserve the embedded Go revision.
- After publication, the distribution job verifies release archives against the original checksums, publishes the version and `latest` tags to GHCR and commits the Homebrew formula to `main`. If it fails, rerun the failed job for the latest release.
- On first publication, check GHCR package visibility and set it to public for anonymous pulls.

## License

Companion’s original code and documentation are licensed under the [MIT License](LICENSE).

The MIT license excludes game and AMC data, including derived maps, road networks, POIs, the telemetry sample and game imagery. Check redistribution rights separately. See [third-party notices](THIRD_PARTY.txt) for bundled dependencies.
