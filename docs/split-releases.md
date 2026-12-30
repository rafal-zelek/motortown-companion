# Market server profiles and component releases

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

The [dedicated server mod](../dedicated/README.md) is not a component of this record and is released separately by the [Release dedicated mod](../.github/workflows/mod.yml) workflow. Neither workflow waits for the other: an EXE build or scan failure does not hold back the mod, and an app candidate needs no mod asset. The mod has its own version and Federation signature, and its own GitHub Releases, tagged `v0.Y.Z-rc.N` and `v0.Y.Z`, with the single asset `mtmod-federation.zip`. Major 0 is reserved for these tags; application tags start at `v1.0.0`.

Each candidate and stable annotated tag records both the SHA-256 of `release-manifest.json` and the digest of the Windows updater's one-file `SHA256SUMS`. Promotion verifies all downloaded bytes against the original tag, rescans the original EXE, signs its existing update payload, and attaches the original release manifest. A candidate built with a different component set, such as a single EXE or one that still contains the dedicated ZIPs, cannot be promoted. Run **Pre-release** with the same base version and the next unused RC number (e.g. rc.2 after rc.1). Test the complete new candidate, then run **Release** with its RC tag. The workflow does not contact a game host.

After downloading all three artifacts and the manifest from one release, verify them with Python 3.11+ in a checkout containing the corresponding tag:

```sh
tag=v1.0.0
assets=dist
test "$(git for-each-ref --format='%(contents:subject)' "refs/tags/$tag")" = \
  "SHA256SUMS:$(shasum -a 256 "$assets/SHA256SUMS" | cut -d' ' -f1) MANIFEST:$(shasum -a 256 "$assets/release-manifest.json" | cut -d' ' -f1)"
python3 release/manifest.py verify "$assets"
```

Additive optional fields retain the protocol major. Changing required fields, their types, identifier scope or semantics requires a new major and an explicit compatibility decision. The browser test `tests/market_compat.py` opens the actual previous Vue build's source and Vite handlers at its pinned Git revision against the current service and static Vue respectively. It uses disposable loopback HTTP servers and SQLite databases. Build the static package, install Python Playwright and its Chromium, then run `python tests/market_compat.py` from the checkout. The release workflow runs this test before candidate publication. Update the pinned client/API pair when adopting a new baseline.

## Pending Windows experiment

Record the build of the game and Companion and two distinct dedicated servers' operator IDs. On the same Windows PC, join A → B → A using a single game process. For each transition record the timestamp, joined server, values and origin of any server/session identifier exposed by the game (session information or available game log), and whether it survives reconnect. Also record the local GPS sender independently. Confirm identifiers track all transitions even when the UDP sender is identical. If the game exposes no stable association, keep explicit profile selection. Preserve observations without keys, tokens or private player IDs.

With the matching manual profile selected, compare desktop and phone Market identity, orders, history and cleared selections across those transitions. Exercise the offline map and local routing. With an unrecognized game version, check the launcher's build warning, native-GPS availability and the same map/UDP path. These hardware checks require Windows with the game and two operator-authorized dedicates.
