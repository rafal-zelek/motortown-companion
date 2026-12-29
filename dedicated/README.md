# Dedicated server integration

Each ZIP includes the private Cargo HTTP service, server Lua scripts, a compiled Windows x64 sampler, UE4SS v4.0.0 (MIT notice in Win64/ue4ss/LICENSE), and the build identity/checksums in manifest.json. The game and its data are supplied by the operator.

Build from the repository root with Python 3.11+, Bash and x86_64-w64-mingw32-g++:

```sh
python3 dedicated/package.py --version 1.0.0 --loader dist/UE4SS_v4.0.0.zip --output dist/dedicated
```

The loader archive is the same pinned upstream asset the Companion uses. The build checks its SHA-256 before extraction and selects the required files explicitly.

## Installation under Wine on Linux

Stop the dedicated process. Use a clean game installation at /runtime/server. Install the contents of the package's Win64 under /runtime/server/MotorTown/Binaries/Win64. Replace the entire ue4ss directory when upgrading or changing flavor. Persist /runtime/fleet-checkpoints with mode 0700 owned by the game process. Provide writable /runtime/production-export, the Wine Z: mapping to / and the native dwmapi override used by UE4SS. Run the game from /runtime/server under the supplied Python checkpoint-entrypoint.py, passing the normal Wine command and its arguments. The game runs independently of Cargo HTTP, Market and Companion.

Set MT_ENABLE_RESUME=1 for fleet checkpoints, reconnect recovery and local admin requests sent with bash resume-all.sh. Set MT_ENABLE_AUTO_REPAIR=1 to request game-billed maintenance when an eligible AI vehicle reaches the existing 10% threshold. Both default off and take effect on startup. Mount only /runtime/production-export at /production read-only in the Cargo process. Keep checkpoint files, code and game process permissions exclusive to the operator/game identity.

Run `python3 cargo-api/cargo_http.py` with Python 3.11+ in the private operator network. It listens on 127.0.0.1:8000 by default. For a container, set MT_CARGO_BIND=0.0.0.0 only on an operator-private network that limits ingress to Market. Mount /config/DedicatedServerConfig.json read-only and set MT_WEB_API_URL to the trusted official game HTTP origin (default http://motortown-api:8080). GET /cargo/sites and /cargo/sites/{guid} use this origin. GET /cargo/drivers, /cargo/shipping, /cargo/production and /cargo/native read exporter snapshots. Failed or stale telemetry yields 503. Cargo HTTP has no action routes. Only Market needs network access to this service.

## Flavors

Prod loads the shipped native DLL once at exporter startup. Both loader reload switches and debug consoles are disabled. The package contains only the ProductionExport mod. Mount production code read-only and update at a planned process restart.

Dev enables the manual loader shortcut and ships a separate watcher so a complete Lua update can be installed before reload. Run commands locally under the operator identity inside the server environment. Pipe a tar of the five files in the packaged ProductionExport/Scripts directory (bare filenames) to `python3 dev/reload.py lua`. On error it restores the prior files and requests a fresh acknowledgement. To return to an older acknowledged version, submit its five files again. For native development, compile the sampler with `bash dedicated/mod/ProductionNative/build.sh OUTPUT BUILD_ID` in the source checkout (32 lowercase hex digits). Send the DLL on stdin to `python3 dev/reload.py native SHA256 BUILD_ID`. Activation waits for an updated sample from that build. On timeout it restores the previous selector. To revert later, resubmit the known-good DLL and ID. Private runtime data under /runtime/production-native is used only by dev. Production can read the same telemetry with that directory absent.

## Offline verification

The dedicated-integration workflow builds both ZIPs, verifies package identities and policies, exercises both sampled native selection paths and Lua watcher callbacks through Lua 5.4 test doubles, and runs the checkpoint RPC fixtures. The operator-command test stages actual Lua tarstreams and native libraries, drives the packaged watcher with test scheduling callbacks, and checks acknowledgement and rollback in the same Lua process. It compiles the sampler source with a POSIX file/PID adapter for this host test. Its additional Wine smoke test opens each packaged sampler with an actual Windows Lua 5.4 process, attempts a native replacement, and checks the process ID, sampled build and rollback. In-game verification additionally requires a separately installed Motor Town dedicated server with the matching game build.
