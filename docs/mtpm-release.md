# Dedicated packages for mtpm

The Federation release publishes the dedicated output under a separate `federation-v<VERSION>` tag. The version comes from `release/versions.json` and both verified legacy ZIP manifests. The existing Companion, Market, and dedicated ZIP build paths still produce their original artifacts.

Choose one of these package paths from the signed release.

| Package path | Package ID | Behavior |
| --- | --- | --- |
| `dedicated-prod` | `rafal.production-export` | Production exporter with UE4SS hot reload disabled |
| `dedicated-dev` | `rafal.production-export-dev` | Exporter plus dev reload tooling and the reload watcher |

The variants claim the same ProductionExport namespace and configuration keys. Each selects its own exact dependency closure at the same version, including the UE4SS loader files, Cargo HTTP service and checkpoint launcher. The release includes the 13 ZIPs for both closures. Each ZIP has one independently managed binary file or directory. The variant packages separately own the selected UE4SS INI keys, their registration line in `Mods/mods.txt` and their two keys in `mtpm-production-export.json`. The dev watcher owns its own registration line. The ZIP metadata contains no game binaries.

## Install on a Wine target

In `motortown.toml`, set the target root to the game installation. Game build comes from the operator's server.

```toml
schema = "motortown/v1"

[project]
name = "dedicated"

[target]
type = "local-wine"
game = "MotorTown"
game_build = "0.7.21-B1194"
loader = "ue4ss"
loader_version = "4.0.0"
platform = "linux-wine-x86_64"
root = "/runtime/server"
```

The example build describes the operator's target. The legacy ZIP has no authoritative game-build compatibility evidence, so these packages declare the loader and platform and mtpm reports game-build compatibility as unknown. Strict compatibility blocks that warning.

Supply a trusted keyring obtained from the publisher through an independently trusted channel, then add one exact variant.

```sh
mtpm add https://github.com/rafal-zelek/motortown-companion/dedicated-prod@1.0.0 \
  --file motortown.toml --keyring release/federation/keyring.json \
  --feature resume=true --feature auto_repair=false
mtpm install --locked --file motortown.toml --keyring release/federation/keyring.json
```

Both flags default to false. Adjust the dependency's `features` in the desired file to change them and use `mtpm install` to update the lock and render the new values. The supported runtime starter reads the rendered JSON and sets `MT_ENABLE_RESUME` and `MT_ENABLE_AUTO_REPAIR` before invoking the existing checkpoint entrypoint. Use it in the server startup command with the normal Wine command and arguments.

```sh
cd /runtime/server
python3 mtpm-launch.py wine64 /path/to/your/server.exe
```

Apply changes before restarting through the normal operator procedure. Auto-repair retains the game-billed maintenance behavior at the existing 10% condition threshold. Cargo HTTP remains a separate service. Follow [the dedicated server runtime instructions](../dedicated/README.md) for Wine, filesystem mounts and the service address.

### Migrate from a manually copied dedicated ZIP

Stop the dedicated process and take a backup of the manual deployment and its runtime data. Install first against a clean dedicated game tree or explicitly relocate the files and directories previously copied from the ZIP. mtpm will refuse to take ownership of an existing unmanaged binary path. Consult the old ZIP's `manifest.json` to identify its files. The federation ownership targets are listed in the signed embedded package manifests.

Keep operator server saves, `DedicatedServerConfig.json`, fleet checkpoints, and production-export state. Keep shared `UE4SS-settings.ini` and `Mods/mods.txt` when they include operator configuration. mtpm edits its declared keys and lines and will preserve unrelated entries. Retain the full underlying UE4SS settings file when its defaults and comments matter to your deployment. Existing UE4SS proxy/DLLs, the exporter namespace, Cargo and launcher paths must be absent or already managed by this profile. For a flavor change, remove the current variant before adding the other.

## Build and verify

The dedicated build produces `dist/dedicated/dedicated-prod.zip` and `dedicated-dev.zip`. The checked-in `creator-release.toml` describes which files and game paths belong to each of the 13 packages, the prod/dev dependencies, and the typed settings. Edit that recipe when the dedicated distribution changes. The bundler compares the common files in both ZIPs and rejects unassigned ZIP members.

From the repository root, build a release from existing dedicated ZIPs with a trusted keyring and its matching publisher signing key:

```sh
mtmod bundle ./dist/dedicated --version "$(jq -r .dedicated release/versions.json)" \
  --commit "$(git rev-parse HEAD)" --key-file /path/to/publisher.pem --output dist/federation/release
mtmod release verify --directory dist/federation/release --keyring release/federation/keyring.json
```

The Federation release workflow runs these operations using the public `rafalzelek/mtmod` image. It downloads the previous Federation release and passes the directory with `--previous-release` so mtmod verifies the baseline signature and checks compatibility. Select **bootstrap** for the first publication. The optional **vt_lookup** input enables hash lookup. The **publish** input sends the verified release files to GitHub. All packaging, SPDX inventory, provenance and signatures are produced by mtmod.

Run the offline contract against the real dedicated inputs and a disposable test key:

```sh
python3 tests/package-contract/verify.py --input dist/dedicated --mtmod /path/to/mtmod
```

The contract checks each package against the original dedicated ZIPs, both dependency closures, the release metadata and the launcher's settings. It also checks reproducibility, tamper detection and a signed upgrade. The signing key used for a real release is provided only to the workflow's bundle step.

## Rotate the publisher keyring

Obtain and verify the initial [release keyring](../release/federation/keyring.json) and [policy authority public key](../release/federation/policy-authority.pub.pem) through a trusted publisher channel. Pin both locally. The publisher holds the private policy authority key separately from the release signing key.

When the publisher issues a new keyring and its detached policy signature, apply the update against your existing public pin.

```sh
mtpm trust rotate --current trusted-keyring.json \
  --candidate new-keyring.json --signature new-keyring.sig \
  --authority policy-authority.pub.pem
```

The command verifies the policy signature and requires a newer revision before replacing the local keyring. Use the updated local keyring for subsequent installs and release verification.
