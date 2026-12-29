#!/usr/bin/env bash
# Concurrent observations of two public read endpoints for one time window.
set -euo pipefail
umask 077
if [[ $# != 5 || ! $5 =~ ^(official|full)$ ]]; then
  echo "usage: $0 OLD_ORIGIN CANDIDATE_ORIGIN OUTPUT_PARENT EXPECTED_SERVER_ID official|full" >&2
  exit 2
fi
out=$(mktemp -d "$3/market-comparison.XXXXXXXX")
printf 'captures: %s\n' "$out"
capture() {
  local name=$1 origin=${2%/} key=$3 path=$4 prefix
  prefix="$out/$name-$key"
  date -u +%FT%TZ > "$prefix.start"
  curl -sS --max-time 30 --output "$prefix.body" --write-out '%{http_code}\n' \
    "$origin/api/market/$path" > "$prefix.http"
  date -u +%FT%TZ > "$prefix.end"
}
jobs=()
for path in status dedicated regions drivers 'history?kind=overview&id=server&seconds=3600'; do
  capture old "$1" "${path%%\?*}" "$path" & jobs+=("$!")
  capture candidate "$2" "${path%%\?*}" "$path" & jobs+=("$!")
done
result=0
for job in "${jobs[@]}"; do wait "$job" || result=1; done
for code in "$out"/*.http; do
  prefix=${code%.http}
  printf '%-24s %s\n' "$(basename "$prefix")" "$(cat "$code")"
  # Legacy Vite serves HTML for unknown routes and has no status contract.
  [[ $prefix == */old-status ]] && continue
  if [[ $(cat "$code") != 200 ]] || ! jq -e 'type == "object" or type == "array"' "$prefix.body" >/dev/null; then
    result=1
  fi
done
if [[ $result == 0 ]]; then
  # Re-read capabilities after observing feeds (the first status may be cold).
  capture candidate "$2" status-after status
  jq -e --arg id "$4" --arg mode "$5" '
    .protocolVersion == 1 and .serverId == $id and
    (.capabilities | .official.available and .players.available and .history.available and
      ([.production.available, .shipping.available, .companyFleet.available] | all(. == ($mode == "full"))))' \
    "$out/candidate-status-after.body" >/dev/null || { echo "unexpected server identity, protocol or capabilities ($5)" >&2; result=1; }
  if jq -e '.serverId?' "$out/old-status.body" >/dev/null 2>&1; then
    jq -e --arg id "$4" '.serverId == $id' "$out/old-status.body" >/dev/null || result=1
  fi
  jq -s '
    def summary: {at: .timestamp, orders: ([.Orders[].ID] | unique), sites:(.Points | keys)};
    map(summary) as [$old, $new] |
    {oldTimeMs:$old.at, candidateTimeMs:$new.at, skewSeconds:((($old.at - $new.at)/1000)|fabs),
     oldSiteCount:($old.sites|length), candidateSiteCount:($new.sites|length),
     oldOrderCount:($old.orders|length), candidateOrderCount:($new.orders|length),
     oldOnlySites:($old.sites - $new.sites), candidateOnlySites:($new.sites - $old.sites),
     oldOnlyOrders:($old.orders - $new.orders), candidateOnlyOrders:($new.orders - $old.orders)}' \
    "$out/old-dedicated.body" "$out/candidate-dedicated.body" > "$out/orders-and-sites.json"
  jq -s '
    def summary: {at:.observedAt, coverage, ai:([.drivers[] | select(.kind=="ai") | .id] | unique)};
    map(summary) as [$old, $new] |
    {oldTime:$old.at, candidateTime:$new.at, skewSeconds:(($old.at - $new.at)|fabs), oldCoverage:$old.coverage, candidateCoverage:$new.coverage,
     oldOnlyAI:($old.ai - $new.ai), candidateOnlyAI:($new.ai - $old.ai)}' \
    "$out/old-drivers.body" "$out/candidate-drivers.body" > "$out/drivers.json"
  jq -s '{commonWindow:[(map(.from)|max), (map(.to)|min)], series:map([.series[].key])}' \
    "$out/old-history.body" "$out/candidate-history.body" > "$out/history-window.json"
  skew=${MAX_SKEW_SECONDS:-65}
  jq -e --argjson max "$skew" '.skewSeconds <= $max and .oldSiteCount > 0 and
    (.oldOnlySites|length) == 0 and (.candidateOnlySites|length) == 0' "$out/orders-and-sites.json" >/dev/null ||
    { echo "different POIs, empty feed or excessive snapshot skew" >&2; result=1; }
  jq -e --argjson max "$skew" '.skewSeconds <= $max' "$out/drivers.json" >/dev/null ||
    { echo "excessive driver observation skew" >&2; result=1; }
  jq -e '.commonWindow[1] > .commonWindow[0]' "$out/history-window.json" >/dev/null ||
    { echo "history windows do not overlap" >&2; result=1; }
fi
exit "$result"
