# Install the dedicated mod with mtpm

Choose `dedicated-prod` for the production exporter or `dedicated-dev` for the exporter with Lua and native hot reload. Both include UE4SS, Cargo HTTP and the checkpoint launcher. Selecting a variant installs its exact dependencies. The release contains 13 packages so mtpm can track independently owned files and directories.

## Install on a Wine target

Run `mtpm init` in the directory where you want to keep the profile and lockfile. Replace the generated `[target]` section with your server settings. Use the actual game build and installation root:

```toml
[target]
type = "local-wine"
game = "MotorTown"
game_build = "0.7.21-B1194"
loader = "ue4ss"
loader_version = "4.0.0"
platform = "linux-wine-x86_64"
root = "/runtime/server"
```

The packages declare loader and platform compatibility. Game-build compatibility is unknown, so strict mode blocks installation. Independently confirm the publisher's [release keyring](../release/federation/keyring.json) and [policy authority public key](../release/federation/policy-authority.pub.pem), and retain local copies. [Federation trust and key rotation](https://github.com/rafal-zelek/motortown-mod-federation/blob/main/docs/trust.md)

After the first Federation release is published, use its exact version in the command below. The example uses `1.0.0`.

```sh
mtpm add https://github.com/rafal-zelek/motortown-companion/dedicated-prod@1.0.0 \
  --keyring /path/to/trusted-keyring.json --feature resume=true --feature auto_repair=false
```

Both features default to false. To change one, edit the dependency in `motortown.toml`, run `mtpm install --keyring /path/to/trusted-keyring.json` and restart the game. Use `mtpm install --locked` with that keyring to reinstall the pinned versions. Auto-repair uses the game's billing at the 10% condition threshold. Start the server from the target root using the installed launcher and your usual Wine command. [Dedicated runtime and Cargo service setup](../dedicated/README.md)

```sh
cd /runtime/server
python3 mtpm-launch.py wine64 /path/to/your/server.exe
```

## Migrate from a manually copied ZIP

Stop the dedicated process and back up the deployment, saves, `DedicatedServerConfig.json`, fleet checkpoints and production-export state. Install on a clean game tree, or move aside the old ZIP's unmanaged binaries and mod directories using its `manifest.json`. Keep your shared `UE4SS-settings.ini` and `Mods/mods.txt` so mtpm can preserve unrelated settings and registrations. Remove an installed variant before switching flavors.

## Release a dedicated build

Run **Dedicated server integration** from `main`. **Off** builds the ZIPs and runs the existing Lua, Cargo and Wine checks. **Verify** signs the verified ZIPs into a downloadable artifact. **Publish** publishes the signed bundle under `federation-v<VERSION>`, using the dedicated version in `release/versions.json`. Enable **bootstrap** only for the first Federation release. **vt_lookup** requests a VirusTotal hash lookup.

The package files, ownership and startup features are declared in `creator-release.toml`. To bundle locally from the finished ZIPs:

```sh
mtmod bundle ./dist/dedicated --version "$(jq -r .dedicated release/versions.json)" \
  --key-file /path/to/publisher.pem --output dist/federation/release
```
