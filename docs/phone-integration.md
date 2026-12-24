# Windows launcher

Run MotorTownCompanion.exe. Minimize to keep the overlay and LAN map active.
Closing the window exits the app. Launch Motor Town separately through Steam.

## Settings

Open Settings on the Windows launcher. Choose Connection for UDP and Follow game GPS,
then click Save settings. Shortcuts configures the gamepad, keyboard and wheel.
The QR code stays on the home screen. LAN clients share the route only.

## Game files

- **Install** adds UE4SS 4 and MTGPS for Steam build 27589408. The EXE includes all eight files. No runtime download is needed.
- **Uninstall** removes the managed files. Identical installations are recognized. Replacements are backed up under `%APPDATA%\MotorTownCompanion\integration`.
- If Motor Town is running, leave Companion open until the game exits. Closing Companion cancels pending requests.
- Local navigation works without the mod. In-game marker placement requires singleplayer and a local driver. The game route reader is separate.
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
