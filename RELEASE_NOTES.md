# Release notes

## v1.0.0 · Jeju navigation

### Windows x64

- Install, update, repair and remove client mods under **Mods**. Add any GitHub repository with a Mod Federation catalog. Opening Companion leaves game files untouched.
- Install GPS Integration to set waypoints in the game. It works on any build of the game where the four functions it calls are unchanged, and was tested on Steam builds 27589408, 27623177 and 27713750. If a waypoint cannot be set, Companion says whether the mod is missing, too old or not ready.
- Check game, telemetry and route status. Toggle the overlay or scan the phone QR code. Closing the launcher exits Companion.
- Configure UDP, game GPS and shortcuts in launcher Settings.
- With GPS Integration installed, the phone asks the game to ignore background gamepad input while active and restores the previous Slate setting when released. Restart the game after updating the mod. Some controller inputs may still reach the game.
- Review stable GitHub updates before downloading. Companion verifies GitHub's attestation of the file and its version before restarting.
- Follow the local game route or use independent navigation. Set a game waypoint in singleplayer or multiplayer.

### Navigation

- Follow the car in a tilted, heading-up view with smooth movement and adaptive zoom.
- Preview the entire route, remaining distance and ETA.
- See the next turn roughly 10 seconds ahead (120–350 m).
- Get lane guidance where the graph identifies parallel approaches.
- See **Turn around** for planned U-turns or when facing against the route.

### Places and cargo

- Tap grouped POIs to browse places by category.
- Find a dropped pin by nearby landmark, direction and distance.
- Combine **Accepts**, **Exports** and **Required storage** under **POI → Cargo filters**.
- Use **Pickup** to find 19 potential small-package loading points in this snapshot.

### Connectivity

- Run one Windows x64 executable with the map and web server built in.
- Choose the UDP listen address, port and optional sender IP.
- Scan the QR code on the launcher home screen to share the same route across LAN devices.

### Fixes

- Tapping outside a panel closes it without dropping a pin.
- Closing POI clears the blue highlight. A dot marks active cargo filters.
- Double-tap zoom no longer selects a destination.
- WebKit uses an orthographic tilt to keep the route and markers aligned.

### Limitations

- Routes end on a nearby road. Guidance, speed limits and ETA are estimates.
- Pickup compatibility is inferred from cargo classes. Live inventory and job availability are unavailable.
- All connected devices share one destination. Use a trusted network.
