# Windows launcher

Run MotorTownCompanion.exe. Minimize to keep the overlay and LAN map active.
Closing the window exits the app. Launch Motor Town separately through Steam.

## Gamepad focus

With [GPS Integration](#gps-integration) installed, the mod requests `Slate.RequireFocusForGamepadInput=1`
while the in-game phone (Companion's overlay) has foreground focus. Closing it or losing the launcher heartbeat
restores the original value on the next active game ticks. It does not edit Engine.ini. The request runs in the game and requires
a new game session after installing an updated mod.

Check `mtmod/data/rafal.gps-integration/gamepad.live` while controlling the phone. `enabled` means the game
reported the setting as active. `unconfirmed` means the request was unsuccessful.
An idle phone reports `idle`. The readback alone cannot confirm how the game handles each controller.

## Settings

Open Settings on the Windows launcher. Choose Connection for UDP,
then click Save settings. Shortcuts configures the gamepad, keyboard and wheel.
The QR code stays on the home screen. LAN clients share the route and the in-game waypoint only.

The launcher window loads from a second listener on `127.0.0.1` with a random port.
Its API needs a token that changes on every start and never reaches the LAN
listener. Every device on the LAN may set or clear the destination, also while
the game runs.

Companion runs once. Starting it again brings the open window to the front. If it
cannot start, a message names the cause. `companion.log`, `companion.log.1` and
`crash.log` are next to `settings.json` in `%APPDATA%\MotorTownCompanion`. A damaged
settings file is kept as `settings.json.corrupt` and the defaults apply.

## Mods

**Mods** lists what the repositories on your list offer. Adding a repository
installs nothing. [Motor Town Mod Federation](https://github.com/rafal-zelek/motortown-mod-federation)
checks, installs, repairs and removes the mods, and downloads UE4SS with the first
one that needs it.

- Close the game first. Companion waits until you choose **Continue**.
- A release without a valid GitHub attestation, or with another content than its
  catalog says, cannot be installed. You decide about VirusTotal findings and
  about versions of the game that the author did not test.
- UE4SS or files that Companion did not install are never overwritten.
- A removed mod keeps its data in `mtmod/data` in the game folder.
- The list, your decisions and the records of installed files are in
  `%APPDATA%\MotorTownCompanion\mods`.

The screen, its API and the installer come from the package `modsui` of
Federation, which describes [the API](https://github.com/rafal-zelek/motortown-mod-federation/blob/main/docs/mods-api.md).

## GPS Integration

The catalog on `main` points to the mod release `v0.2.0`, which is not published: **Install** currently ends with a download error (HTTP 404). The behaviour below is from the code and offline tests, not from the game.

Local navigation and the route of the game work without a mod. A waypoint in the
game needs `rafal.gps-integration`. It writes to
`mtmod/data/rafal.gps-integration` in the game folder, and `status.json` there tells
Companion about it once a second:

```json
{"protocol": 1, "modVersion": "1.1.0", "gameBuild": "27623177", "state": "notReady", "reason": "no-session"}
```

- `protocol` rises when the files between the mod and Companion change. Companion
  needs at least `minGPSProtocol` in `cmd/companion/gpsmod.go`, and asks for an
  update of the mod otherwise.
- `gameBuild` is the Steam build that the mod recognized, or empty.
- `state` is `ready` or `notReady`. `reason` is then a short code, such as
  `wrong-build` or `no-session`.
- A file older than three seconds means that the game is not running with the mod.

## Updates

The launcher follows GitHub's `releases/latest` link on startup. It must lead to a
release of the app, `v1.0.0` or later; releases of the mods are never marked as latest. Review the notes
and choose **Update** to download, verify and restart. **Later** keeps the current
version. No stable release exists yet, so it reports "No stable release found." No account is required. A failed check leaves the map usable.

Stable releases include `SHA256SUMS` and `update.sig`. Ed25519 signs the UTF-8
release tag, one LF and the exact checksum file. The launcher pins the policy root in
`internal/release/root.pub`. Before and after downloading the EXE it fetches
the [signed key list and blocked hashes](../updates/README.md) from main.
A missing, invalid, expired or rolled-back policy stops the update. The update signature is separate from Windows Authenticode.
The updater keeps the previous executable with a `.previous` suffix and restores
it if starting the replacement fails. It cannot detect crashes after startup.
