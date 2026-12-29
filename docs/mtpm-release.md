# Dedicated mod through Federation

Federation installs one domain package, `rafal.production-export`, at package path `dedicated`. The shared runtime belongs to mtpm. The Companion EXE and dedicated mod share the same candidate/stable GitHub Release; its `mtmod-federation.zip` asset contains the signed mod bundle.

## Operator

Install `mtpm`, obtain the publisher's trusted keyring through your trusted channel, and stop the server. Use a clean game installation or move an earlier unmanaged UE4SS/ProductionExport installation aside first. mtpm refuses to take ownership of existing runtime binaries. It merges its INI keys and mod registration while preserving unrelated settings.

**Production is currently gated:** the pinned stock UE4SS DLL contains reload/development APIs. mtpm rejects the default production flavor until a verified runtime with those APIs compiled out is available. The following explicit opt-in installs the development runtime, including its management interface.

```sh
export MOTORTOWN_TRUST_KEYRING=/path/to/trusted-keyring.json
mtpm init
```

The default desired file is `motortown.toml`; its lock is `motortown.lock`. Set the generated target to the actual game root/build and add the runtime opt-in:

```toml
[target]
game = "MotorTown"
game_build = "0.7.21-B1194"
root = "/runtime/server"

[runtime]
dev = true
```

mtpm selects and locks its bundled Federation runtime version automatically. It installs verified UE4SS files beneath `MotorTown/Binaries/Win64`. Internet access is needed for the pinned official UE4SS archive on first installation. For offline installation, set `MTMOD_UE4SS_ARCHIVE` to a local copy of that exact archive; a different digest is rejected. Under Wine, retain the native `dwmapi` override required by UE4SS.

Install an available stable version with typed feature/config overrides:

```sh
mtpm add https://github.com/rafal-zelek/motortown-companion/dedicated@1.0.0 \
  --feature resume=true --feature auto_repair=true \
  --config auto_repair.threshold=0.37
```

Use the exact published candidate version, such as `@1.0.0-rc.1`, for the shared RC. Both features default to false; the default repair threshold is `0.10`. The generated `mtmod/config/rafal.production-export.json` contains separate `features` and `config` objects. These settings are startup inputs; restart the game after installation or configuration changes. Resume still requires its writable checkpoint/state directories and the dedicated checkpoint launcher.

```sh
mtpm install --locked
mtpm update --check
mtpm update rafal.production-export --to 1.0.1
mtpm remove rafal.production-export
```

To change settings, edit the dependency in `motortown.toml` and run `mtpm install`. `--locked` reinstalls the pinned package, runtime and configuration. Removal restores mtpm-owned shared settings and preserves operator-modified files.

A successful signed CI build can be installed before a public Release exists:

```sh
mtpm add https://github.com/rafal-zelek/motortown-companion/dedicated@FULL_40_CHARACTER_LOWERCASE_COMMIT_SHA
```

Replace the placeholder with the complete commit SHA. CI must have uploaded `mtmod-federation-<SHA>` for that commit. Actions artifact retention limits availability. Once expired/deleted, rebuild that same commit or publish a durable Release; a locked reinstall accepts a replacement artifact ID only when the authenticated manifest and package bytes still match its pins. For private repositories, set `MOTORTOWN_GITHUB_TOKEN` with repository Contents/Actions read access and authorize any required SSO access. No source checkout or build script runs during installation.

## Author

Build the mod into a fresh `dist/dedicated/federation/` directory first. It contains the finished `Scripts/`, native sampler and supporting files; `creator-release.toml` supplies features, typed settings, entrypoints and native reload contract. Keep signing keys outside the build input. Configure these once:

```sh
export MTMOD_SIGNING_KEY_FILE=/path/to/publisher.pem
export MTMOD_TRUSTED_KEYRING="$PWD/release/federation/keyring.json"
```

From the mod checkout, create one signed bundle:

```sh
mtmod bundle dist/dedicated/federation --output dist/federation/release
```

The recipe supplies the stable version. Add `--tag v1.0.0-rc.1` for a candidate or `--snapshot` for a signed commit build. Use `--previous-release auto` when bundling an update against published history. For a shared RC/stable Release, bundle from its matching source commit and tag; `--tag` selects the exact existing product Release tag.

Publication is optional and separate:

```sh
mtmod publish dist/federation/release --to github
```

This attaches `mtmod-federation.zip` to the existing shared product Release. Publishing requires `GH_TOKEN` with repository Contents write access. CI's **Build and release** workflow performs the corresponding Build/snapshot, Pre-release and Release steps; stable promotion uses the existing candidate payload rather than silently rebuilding it. No separate Federation release cycle is required.
