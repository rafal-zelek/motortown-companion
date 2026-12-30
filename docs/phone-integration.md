# Windows launcher

Run MotorTownCompanion.exe. Minimize to keep the overlay and LAN map active.
Closing the window exits the app. Launch Motor Town separately through Steam.

## Gamepad focus

With MTGPS installed, the mod requests `Slate.RequireFocusForGamepadInput=1`
while the phone has foreground focus. Closing it or losing the launcher heartbeat
restores the original value on the next active game ticks. It does not edit Engine.ini. The request runs in the game and requires
a new game session after installing an updated mod.

Check `ue4ss/Mods/MTGPS/gamepad.live` while controlling the phone. `enabled` means the game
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

## Game files

- **Install** adds UE4SS 4 and MTGPS for Steam builds 27589408 and 27623177. The EXE includes all eight files. No runtime download is needed.
- **Uninstall** removes the managed files. Identical installations are recognized. Replacements are backed up under `%APPDATA%\MotorTownCompanion\integration`.
- If Motor Town is running, leave Companion open until the game exits. Closing Companion cancels pending requests.
- Local navigation works without the mod. In-game marker placement requires the local driver and works in singleplayer and multiplayer. The game route reader is separate.
- A different loader or changed file blocks replacement. Other mods and generated data stay on disk.

## Updates

The launcher checks the latest stable GitHub release on startup. Review the notes
and choose **Update** to download, verify and restart. **Later** keeps the current
version. No account is required. A failed check leaves the map usable.

Stable releases include `SHA256SUMS` and `update.sig`. Ed25519 signs the UTF-8
release tag, one LF and the exact checksum file. The launcher pins the policy root in
`internal/release/root.pub`. Before and after downloading the EXE it fetches
the [signed key list and blocked hashes](../updates/README.md) from main.
A missing, invalid, expired or rolled-back policy stops the update. The update signature is separate from Windows Authenticode.
The updater keeps the previous executable with a `.previous` suffix and restores
it if starting the replacement fails. It cannot detect crashes after startup.
