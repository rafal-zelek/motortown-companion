# Companion map and Market

The Windows build embeds the Vue production bundle from `web/`. For a static host, run the following from the repository root.

```sh
cd frontend
npm ci
npm run build:static
```

Serve the contents of `dist/companion-web.tar.gz` at the origin root. The archive includes the Jeju road graph, POI catalog, potential cargo connections and third-party notices. The home page opens the GPS map. On the hosted edition it is a browsable catalog. A local Companion supplies live GPS, routing and multiplayer waypoint handling to its own desktop and phone clients.

Open Market on either map, or visit `/?market&dedicated`. The hosted client reads `/api/market/` on its own origin. To use a separate public Market origin, set `VITE_MARKET_URL` to its HTTP(S) API prefix at build time and allow the frontend origin on the Market host. The URL is public. The embedded bundle reads the active Companion server profile. Operators may also serve the hosted edition and proxy Market under the same origin.

Live views refresh source capabilities independently. A change to the API prefix, game profile or reported Market server clears the active view and its history requests. An API without a status endpoint uses the legacy feed and its observation timestamps. Separate servers without a reported identifier must use distinct API prefixes or Companion profiles. The map and static cargo graph work without Market. The graph describes potential shipments. Orders and pickup availability require server observations.

Build verification for the three source combinations, an exporter outage and switching servers uses Chromium with loopback fixtures at desktop and mobile widths.

```sh
uv run --with playwright tests/market_modes.py
```
