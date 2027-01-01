# MotorTown Companion - Second Screen GPS

> Listing text for v1.0.0, which is not released. Not verified on Windows or in the game.

## Short description

Turn your phone, tablet or second monitor into a GPS for Motor Town: Behind The Wheel. Drive with the HUD off, follow turn-by-turn directions across Jeju and find cargo stops by what they produce or accept. One Windows x64 app that can also install mods.

## Full description

MotorTown Companion reads your vehicle position from the game's official UDP telemetry. Open the map in a browser, choose a destination and drive. Your PC calculates the route and shares it with devices on your local network.

### Features

- Live position, speed, road speed limits and ETA
- Tilted driving view with automatic zoom and rerouting
- Turn and U-turn prompts, plus suggested lanes at supported junctions
- Searchable Jeju map with grouped places and dropped pins
- Cargo filters for outgoing goods, accepted goods and estimated storage
- Pickup preset for places that produce small packages

### Setup

1. Close the game. Run MotorTownCompanion.exe on your gaming PC. For waypoints in the game, install GPS Integration under Mods. Leave it running and start Motor Town.
2. In Motor Town, enable Telemetry Output and select Motor Town v1.
3. Set the destination to 127.0.0.1 and UDP port 33330 if the app and game run on the same PC. Otherwise use the app PC's LAN IPv4 address.
4. Take the driver's seat. Click Open map in the launcher. You can also open http://127.0.0.1:33331/ on the app PC.
5. For a phone or tablet, join the same trusted network and scan the QR code on the launcher home screen. Choose the correct network address if several appear.
6. Tap a place or road, then select Set destination.

### Before you drive

- On the game PC, Companion follows the active game route automatically. Set in game replaces your personal waypoint in singleplayer or multiplayer.
- Lane suggestions follow the route. Cargo filters show potential loads. Check actual jobs and vehicle capacity in the game.
- All connected devices share the route. Receiver settings are available in the Windows launcher only. The local server uses unencrypted HTTP without a password. Use a trusted private network and keep port 33331 off the public internet.
- GPS Integration finds the four game functions it calls by their code and works on any build of the game where these are unchanged; it was tested on Steam builds 27589408, 27623177 and 27713750. On a build that changed one of them it stays off and Companion says so. Mods are checked and installed through Motor Town Mod Federation, which downloads UE4SS. Another copy of UE4SS in the game folder has to be moved away first.

### Removal

Close the game, remove your mods under Mods, then close and delete the app.
