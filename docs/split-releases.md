# Market server profiles and releases

## Choose the game server

In the Windows launcher open **Settings → Market**, enter a name for the game server and the absolute Market API prefix (e.g. `http://192.0.2.10:33342/api/market/`), then **Save and use**. Repeat for each server. Selecting a saved entry fills the two fields. **Save and use** activates it, **Use offline map** clears the selection and **Remove profile** deletes the selected entry. Changing the server in Motor Town is a separate manual operation.

The EXE saves `market-profiles.json` next to `settings.json`. Desktop and phone clients on its LAN origin share the active selection through the read-only `GET /api/market-profile` endpoint. It returns `{"serverId":"","marketUrl":""}` on first launch or after choosing the offline map. The label is local to the EXE. The remote Market's `/status` returns the operator's world identity. Only the launcher can read and write the profile list, at `/api/market-profiles` on its own loopback listener. Use a public reader URL without credentials that both devices can resolve. For separate browser origins configure the Market service's allowed origins, including the phone-facing Companion origin. Web API keys belong on the Market host.

Hosted Vue uses its own origin's `/api/market/` by default. For another API domain configure `VITE_MARKET_URL` when building the static app or proxy the prefix at the web server.

## Release record

The existing manual Build, Pre-release and Release workflow builds the three components and attaches them with `release-manifest.json`. The top-level release is the stable target version, including during candidate testing. The artifact versions, SHA-256 digests and integer Market/Cargo protocol majors are separate fields. Companion and hosted Vue share the frontend package version; Market owns its package version; the protocol majors come from `release/versions.json`. A component-only update can deploy any subset of the recorded files with compatible protocol majors. Compare hashes to keep byte-identical installed files.

| Component | Release asset |
|---|---|
| Companion with embedded Vue | MotorTownCompanion.exe |
| Hosted Vue | companion-web.tar.gz |
| Standalone Node Market | market-api.tar.gz |

The mods (the [dedicated server mods](../dedicated/README.md) and GPS Integration) are not components of this record and are released together by the [Release mods](../.github/workflows/mods.yml) workflow. Neither workflow waits for the other: an EXE build or scan failure does not hold back the mods, and an app candidate needs no mod asset. The mods have their own version and Federation attestation, and their own GitHub Releases, tagged `v0.Y.Z-rc.N` and `v0.Y.Z`, with the single asset `mtmod-federation.zip`. Major 0 is reserved for these tags; application tags start at `v1.0.0`.

Each candidate and stable annotated tag records both the SHA-256 of `release-manifest.json` and the digest of the Windows updater's one-file `SHA256SUMS`. Promotion verifies all downloaded bytes against the attestations and the original tag, rescans the original EXE, and attaches the original release manifest. A candidate built with a different component set, such as a single EXE or one that still contains the dedicated ZIPs, cannot be promoted. Run **Pre-release** with the same base version and the next unused RC number (e.g. rc.2 after rc.1). Test the complete new candidate, then run **Release** with its RC tag. The workflow does not contact a game host.

No published release has a manifest yet (`v1.0.0-rc.1` predates it), so the tag check below was not run; `release/manifest.py verify` was run on a local build.

After downloading all three artifacts and the manifest from one release, verify them with Python 3.11+ in a checkout containing the corresponding tag:

```sh
tag=v1.0.0
assets=dist
test "$(git for-each-ref --format='%(contents:subject)' "refs/tags/$tag")" = \
  "SHA256SUMS:$(shasum -a 256 "$assets/SHA256SUMS" | cut -d' ' -f1) MANIFEST:$(shasum -a 256 "$assets/release-manifest.json" | cut -d' ' -f1)"
python3 release/manifest.py verify "$assets"
```

Additive optional fields retain the protocol major. Changing required fields, their types, identifier scope or semantics requires a new major and an explicit compatibility decision.

## Maintainer setup

- Set the secret `VT_API_KEY`. There is no signing key and no runner of your own: all jobs run on GitHub's hosted runners.
- Update the base version in the frontend package and lockfile, and add its heading in `RELEASE_NOTES.md`.
- **Build** submits the EXE to standard VirusTotal and keeps the artifacts, with a warning, if the scan fails. Treat the upload as shared.
- **Pre-release** publishes the three components and their manifest after the scan and browser tests pass.
- **Release** requires both [attestations](#what-the-attestations-prove) of the candidate's files for the RC tag and its commit, verifies the files against the manifest pinned to that tag, rescans it and promotes it without rebuilding.
- **Release with known issue** accepts only the reviewed Bkav and Symantec findings for one pinned EXE hash, that of `v1.0.0-rc.1` ([verdict.jq](../.github/scripts/verdict.jq)). That candidate has no manifest and cannot be promoted.

Pre-release and Release create the tag and a draft, then start [`publish.yml`](../.github/workflows/publish.yml) at that tag. It compares the draft with the tag, requires the build attestation described [below](#what-the-attestations-prove), has GitHub attest all files, attaches `MotorTownCompanion.exe.sigstore.json` and publishes. If it fails, the release stays a draft; run it again with `gh workflow run publish.yml --ref v1.0.0`. Neither workflow has run since these checks were added; `.github/scripts/test-release.sh` runs their shell steps against a fake GitHub.

## What the updater checks

The launcher downloads the attestation and the EXE from the release, and installs the EXE only if all of this is true:

- The version is a stable `vX.Y.Z` above the running one.
- [Sigstore](https://www.sigstore.dev) issued the certificate of the attestation, and it is in the public log.
- The attestation names the repository by its GitHub ID and its owner's ID, `publish.yml`, the tag of that version, and a GitHub-hosted runner.
- It covers the SHA-256 of the downloaded EXE.

It cannot skip a failed check. Sigstore's keys are refreshed at each update and kept in `%APPDATA%\MotorTownCompanion\sigstore`, so an old copy still updates after Sigstore changes them. Without access to `tuf-repo-cdn.sigstore.dev` it uses the last known ones.

There is no revocation list. To withdraw a bad release, delete it on GitHub, and launchers no longer find it. A launcher that already installed it keeps it until a higher version is out.

## What the attestations prove

There are two, and GitHub signs both on its own runners:

| By | At | Files | Says |
| --- | --- | --- | --- |
| `manual.yml` | `main`, for each candidate | EXE, web, market, `release-manifest.json` | A run of `manual.yml` at this commit of `main` built and scanned exactly these files. |
| `publish.yml` | The release tag | All release files | `publish.yml` released these files under this tag. |

`publish.yml` attests nothing whose files lack the first one for the commit of the tag. So the attestation that the launcher checks means: these bytes came out of the build on GitHub's runner from the commit that the tag names, and that commit was `main`. `manual.yml` asks GitHub which runner built the files before it attests them, because a self-hosted one can have the same label. A stable release has the bytes of its candidate and names the candidate's commit.

They do not prove:

- that the source, the npm, Go and Python packages or the actions used by the build are harmless, or that a second build gives the same bytes;
- anything against someone who can push to `main`, or who can create a `v*` tag and start workflows there: GitHub runs `publish.yml` as it is at that tag, so a changed copy can skip its own checks. Only repository rules for `main` and tags prevent that;
- that `LICENSE`, `THIRD_PARTY.txt`, `RELEASE_NOTES.md` and the checksum files came from the build. Only the second attestation covers them.

## Releasing the mods

[`creator-release.toml`](../creator-release.toml) holds all mods: the [dedicated server mods](../dedicated/README.md) `rafal.market-feed`, `rafal.fleet-repair`, `rafal.fleet-resume` and `rafal.stuck-log`, and GPS Integration (`rafal.gps-integration`, game client). They share one version, one tag and one `mtmod-federation.zip`. Mod tags are `v0.Y.Z`; the tag numbers the release line, so it differs from the mods' version.

For a new release raise `version` in the recipe, update the catalog that launchers read with the tag the release will get, and commit both:

```sh
mtmod catalog --tag v0.2.0
```

Until the release that the catalog on `main` names exists, launchers cannot download GPS Integration.

The owner runs the [workflow](../.github/workflows/mods.yml) on `main` (these commands were not run for this page):

```sh
gh workflow run mods.yml --ref main -f channel=snapshot
gh workflow run mods.yml --ref main -f channel=rc -f tag=v0.2.0-rc.3
gh workflow run mods.yml --ref main -f channel=stable -f tag=v0.2.0 -f promote-from=v0.2.0-rc.2
```

| Channel | Result | Version of the mods |
| --- | --- | --- |
| `snapshot` | Attested workflow artifact, nothing published | `1.1.0-snapshot.g<commit>` |
| `rc` | GitHub prerelease `v0.Y.Z-rc.N` with `mtmod-federation.zip` | `1.1.0-rc.N` |
| `stable` | GitHub release `v0.Y.Z` with the promoted candidate, not rebuilt | `1.1.0` |

The workflow creates the release and its tag. It needs no key: GitHub attests each release. `VT_API_KEY` makes it upload the mod packages to VirusTotal, which is public.

To build and test the release input locally, run `bash mod/build.sh` and `uv run mod/tests/offline.py`.

## Manual E2E on Windows

Not run yet for the current `main`.

1. Run **Build and release** on `main` with **Build**.
2. Verify the EXE checksum. Install GPS Integration under **Mods** (needs a published mod release matching the catalog), then start Motor Town.
3. Check telemetry, reconnect, controller focus, local routing and waypoint replacement in singleplayer and multiplayer.
4. While the game runs, try to remove the mod: Companion must ask you to close the game. Close it and choose **Continue**. Setting a waypoint must then say that the mod is not installed.

## Pending Windows experiment

Record the build of the game and Companion and two distinct dedicated servers' operator IDs. On the same Windows PC, join A → B → A using a single game process. For each transition record the timestamp, joined server, values and origin of any server/session identifier exposed by the game (session information or available game log), and whether it survives reconnect. Also record the local GPS sender independently. Confirm identifiers track all transitions even when the UDP sender is identical. If the game exposes no stable association, keep explicit profile selection. Preserve observations without keys, tokens or private player IDs.

With the matching manual profile selected, compare desktop and phone Market identity, orders, history and cleared selections across those transitions. Exercise the offline map and local routing. With an unrecognized game version, check the launcher's build warning, native-GPS availability and the same map/UDP path. These hardware checks require Windows with the game and two operator-authorized dedicates.
