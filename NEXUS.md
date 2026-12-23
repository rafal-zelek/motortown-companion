# MotorTown Companion - Second Screen GPS

## Short description

Turn your phone, tablet or second monitor into a GPS for Motor Town: Behind The Wheel. Drive with the HUD off, follow turn-by-turn directions across Jeju and find cargo stops by what they produce or accept. One Windows app, no game files to change.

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

1. Run MotorTownCompanion.exe on a Windows x64 PC. Keep its window open.
2. In Motor Town, enable Telemetry Output and select Motor Town v1.
3. Set the destination to 127.0.0.1 and UDP port 33330 if the app and game run on the same PC. Otherwise use the app PC's LAN IPv4 address.
4. Take the driver's seat. The map opens in your browser. You can also open http://127.0.0.1:33331/ on the app PC.
5. For a phone or tablet, join the same trusted network and scan the QR code in Connection. Choose the correct network address if several appear.
6. Tap a place or road, then select Set destination.

### Before you drive

- The app calculates its own routes. It cannot change the in-game GPS or control your vehicle.
- Lane suggestions follow the route. Cargo filters show potential loads. Check actual jobs and vehicle capacity in the game.
- All connected devices share the route and receiver settings. The local server uses unencrypted HTTP without a password. Use a trusted private network and keep port 33331 off the public internet.
- No mod loader or game installation changes are required.

### Removal

Close the app and delete MotorTownCompanion.exe. To remove saved receiver settings, delete the MotorTownCompanion folder under %AppData%.
