# MotorTown Companion

Standalone Jeju navigation for Motor Town: Behind The Wheel. The executable contains the web app, road graph, terrain and places. Go calculates shared directions from the car's official UDP position. The destination lives in Companion only.

## Run

1. Launch MotorTownCompanion.exe. Keep its window open.
2. In Motor Town enable Telemetry Output, choose Motor Town v1, target the receiver's IPv4 address (127.0.0.1 on the same PC) and port 33330. Drive as the driver.
3. Open Connection to change the receiving interface, port or optional sender IP filter. Scan the QR code on a phone on the same trusted network.
4. Search or tap a place or road, then choose Set destination. The arrow switches to a tilted, heading-up view with speed-dependent zoom. Drag or pinch to explore in 2D.

Tap a group, expand a category and select a place. Tap outside to dismiss. Under POI → Cargo filters, combine Accepts, Exports and Required storage. Pickup matches small-package outputs. These are potential loads from recipes, not live jobs or verified vehicle capacities.

During navigation the turn card appears about 10 seconds ahead (120–350 m). Paired lanes are inferred from junction IDs, lane numbers and geometry. The highlighted lane belongs to the planned route. The app does not detect the car’s lane.

The default HTTP listener uses all IPv4 interfaces on port 33331. Use -http 127.0.0.1:33331 for local access. HTTP and UDP are unencrypted. No pairing is required. Anyone with network access can view the position and change the route and receiver settings. Use a trusted LAN. UDP settings persist under MotorTownCompanion in the user config directory.

## Develop

Use Go 1.27.5+, Node 24 and npm. On macOS or Linux:

- ./dev.sh starts the loopback preview on port 5180 with a synthetic 60 Hz driver on UDP 33340. The mock follows a fixed drive irrespective of the selected destination. It updates navigation fields in the official v1.2 example packet. Other fields are fixture values.
- In frontend, run npm run storybook for component examples on port 6006.
- ./build.sh tests the Go packages and writes a single Windows x64 binary under dist. Build the web app first when using go build directly.
- After building the frontend, run go build -o dist/companion ./cmd/companion and go build -o dist/mock ./cmd/mock, then uv run --with playwright python tests/smoke.py with Chrome installed.

## Data

Private evaluation snapshot. Jeju roads and game POIs come from Steam build 27589408. Terrain and additional places derive from AMC 721a. Production and delivery labels describe recipes and demand. Road distance, manoeuvres and ETA are estimates. Routes end on a nearby road. Paths can differ from the game. Check data redistribution rights before publication. Third-party notices are in THIRD_PARTY.txt.
