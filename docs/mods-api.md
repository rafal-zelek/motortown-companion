# Mods API

What the launcher's Mods screens ask the Go side for. The types are in
`frontend/src/mods/api.ts`; `frontend/src/mods/mock/mock.ts` is a working
reference for the behaviour.

## Where it listens

Serve `/api/mods/…` from a **separate listener bound to loopback only**, not
from the LAN server that phones use.

- Pass its origin to the launcher page, either as `window.mtModsApi` set before
  the page's scripts run, or as `?launcher&modsApi=http://127.0.0.1:PORT`.
  The page accepts only `http://127.0.0.1`, `http://localhost` or
  `http://[::1]`, with a port. Without it the page calls its own origin.
- Every request carries `X-Launcher: <launcher token>`. Refuse a non-loopback
  peer or a wrong token with `403`, as `/api/integration` does.
- Check the `Host` header against the listener's own address (DNS rebinding).
- The page is on another origin (another port), so CORS is needed:
  - `Access-Control-Allow-Origin`: the launcher page's exact origin, never `*`.
  - Answer `OPTIONS` preflight (without requiring the token) with
    `Access-Control-Allow-Methods: GET, POST, DELETE` and
    `Access-Control-Allow-Headers: X-Launcher, Content-Type`.
  - If the handler uses `http.CrossOriginProtection`, add that origin as trusted.
- `Cache-Control: no-store` on JSON.

## Launcher page headers

The page adds this policy as a `<meta>` for the launcher view. Send it as a
header too when serving `/?launcher`, where it applies from the first byte and
can also forbid framing:

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' http://127.0.0.1:PORT; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
```

`index.html` is shared with the map and market pages; don't put this policy on
them without checking them first.

## Rules for every response

- Everything from a catalog is attacker-controlled. Apply the limits of the
  catalog format, strip control and text-direction characters, send plain text.
  The page only ever creates text nodes from it.
- The page never contacts GitHub. Images are paths under `/api/mods/images/`.
- Errors are `{"error": "<code>", "message": "<optional>"}` with a 4xx or 5xx
  status.
- Request bodies are JSON with `Content-Type: application/json`.

## Endpoints

| Method and path | Body | Answer |
| --- | --- | --- |
| `GET /api/mods` | | `Overview`. Local state and cached catalogs only; **no network**, the page asks every 2 s. |
| `POST /api/mods/check` | `{"force": bool}` | `Overview` after fetching catalogs. `force: false` (opening Mods) skips a check made within the last hour. Offline is not an error: `offline: true` and the saved catalogs. |
| `POST /api/mods/repos` | `{"url": string}` | `{"repo": "owner/name", "name": string}`. Installs nothing. If the request is cancelled, save nothing. |
| `DELETE /api/mods/repos/{owner}/{name}` | | `Overview`. Only removes the list entry; installed mods become orphans. |
| `GET /api/mods/items/{modId}` | | `ModDetails` |
| `GET /api/mods/images/{id}` | | PNG or JPEG bytes, re-encoded by Go. |
| `POST /api/mods/notice` | `{}` | `204`. The first-install notice was accepted. |
| `POST /api/mods/operations` | `OperationRequest` | `Operation` (`201`) |
| `GET /api/mods/operations/{id}` | | `Operation`; `404` when unknown |
| `POST /api/mods/operations/{id}/answer` | `OperationAnswer` | `Operation` |
| `POST /api/mods/open` | `{"url": string}` or `{"operationId": string}` | `204`. Opens the browser, or Explorer on the folder of the files the operation reported. |

`POST /open` with a URL accepts only `https://github.com/…` and
`https://www.virustotal.com/…`; anything else is `400`. Pass the URL to the OS
as a single argument, never through a shell.

"Bring back Companion's own mods" is `POST /repos` with
`github.com/rafal-zelek/motortown-companion`.

### Add repository errors (`422`)

| `error` | When |
| --- | --- |
| `invalid` | not a GitHub repository link (`.git`, `/tree/…` and no scheme are fine) |
| `notFound` | no such repository, a private one, or no `mtmod-catalog.json`; one text for all three |
| `serverOnly` | only dedicated-server mods |
| `badCatalog` | the catalog has an error |
| `newerCatalog` | the catalog needs a newer Companion |
| `duplicate` | already on the list |
| `offline` | GitHub can't be reached |

## Shapes

```ts
type Localized<T = string> = { en: T; pl?: T }; // en = the author's base text

type Overview = {
  game: { running: boolean; build: string };   // build: "0.7.21-B1194"
  repositories: { repo: string; name: string; gone: boolean; mods: ModSummary[] }[];
  orphans: ModSummary[];                       // installed, repository removed
  checkedAt: string | null;                    // ISO 8601
  checking: boolean;
  offline: boolean;
  noticeAccepted: boolean;
  gpsModId: string;                            // the Companion GPS mod's id
  operationId: string | null;                  // an open operation, for a reloaded window
};

type ModSummary = {
  id: string; repo: string; name: string; summary: Localized;
  icon: string | null; cover: string | null;   // image paths
  state: "notInstalled" | "installed" | "updateAvailable" | "needsRepair" | "blocked";
  version: string;                             // latest in the catalog
  installedVersion?: string;
  gameChanged?: boolean;                       // game updated since install; a hint only, false while the mod needs repair
  block?: { kind: HardBlockKind; version: string; releaseUrl: string };
};

type ModDetails = ModSummary & {
  homepage?: string;                           // shown only if https://github.com/<same owner>/…
  description: Localized;                      // Markdown subset
  changes: Localized<string[]>;
  screenshots: { image: string; caption: Localized }[];
  versions: { version: string; date?: string; notes: string[] }[]; // newest first
  testedBuilds: string[];
  nativeCode: boolean | null;                  // null until the package was inspected
  provenance: {
    status: "verified" | "rejected" | "notChecked" | "offline"; // rejected = attestation only
    virusTotal?: { status: "clean" | "flagged" | "none"; flagged: number; total: number; date?: string; url?: string };
    accepted: boolean;
    technical?: { id: string; tag: string; sha256: string; commit: string };
  };
};
```

State rules: `needsRepair` wins over everything; an older version is never an
update; a repository that is `gone` or removed offers no update; a blocked new
version leaves an installed mod `installed` with `block` set.

## Operations

```ts
type OperationRequest = {
  action: "install" | "update" | "remove" | "repair";
  modIds: string[];
  removeRepository?: string;   // with "remove": drop this repository afterwards
};

type Operation = {
  id: string;
  action: OperationRequest["action"];
  mods: { id: string; repo: string; name: string; icon: string | null; version: string; installedVersion?: string }[];
  repo?: string;
  state: "running" | "blocked" | "done" | "failed" | "cancelled";
  step: "check" | "download" | "verify" | "install" | "remove" | "repair";
  cancellable: boolean;                          // false while files are written
  progress?: { received: number; total: number }; // bytes, during download
  blocker?: Blocker;                              // when blocked
  error?: { reason: "modifiedFiles" | "other"; message?: string; paths: string[] }; // when failed
};

type OperationAnswer =
  | { answer: "continue" }                  // check again / try again
  | { answer: "accept"; digest: string }    // only unknownBuild, flagged, unscanned
  | { answer: "cancel" };
```

Steps: install and update `check, download, verify, install`; remove
`check, remove`; repair `check, repair`. Nothing in the game folder changes
before `install` / `remove` / `repair`, and a failed update keeps the previous
version.

The page polls about every 300 ms while `state` is `running`, and while blocked
on `gameRunning`. It never moves on by itself: after the game closes the player
clicks Continue.

One operation at a time: `POST /operations` while one is running is
`409 busy`; a blocked one is discarded by the new request. `cancel` while not
cancellable is `409`.

### Blockers

| `kind` | Step | Fields | Accepted answers |
| --- | --- | --- | --- |
| `gameRunning` | check, install | `running` (keep it current) | continue, cancel |
| `foreignLoader` | check | `paths` | continue, cancel |
| `unknownBuild` | check | `build`, `testedBuilds` (newest first), `digest` | accept, cancel |
| `offline` | download | | continue, cancel |
| `downloadFailed` | download | | continue, cancel |
| `attestationMissing` | verify | `releaseUrl` | cancel |
| `attestationInvalid` | verify | `releaseUrl` | cancel |
| `catalogMismatch` | verify | `releaseUrl` | cancel |
| `releaseReplaced` | verify | `releaseUrl` | cancel |
| `flagged` | verify | `digest`, `flagged`, `total`, `detections: {engine, name}[]`, `reportUrl` | accept, cancel |
| `unscanned` | verify | `digest` | accept, cancel |
| `interrupted` | install | `modId` | cancel (the page starts a `repair`) |

There is deliberately no way to waive the attestation, a catalog mismatch or a
replaced release: `accept` on them is `409`. Acceptance is bound to the echoed
`digest` (a different digest is `409`) and stored per file; for `unknownBuild`
store it with the game executable's digest as well. The four hard kinds also
set `block` on the mod until the author publishes a new version.
