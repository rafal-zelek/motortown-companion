#!/usr/bin/env bash
set -euo pipefail
sha=773c2a459f7a2b3455ae2eed3775eba137155e2bc1f4427a5b28efebc70702a1
check() {
  local report result
  report=$(jq -nc --arg sha "$sha" '{
    meta:{file_info:{sha256:$sha}},
    data:{attributes:{
      status:"completed", stats:{malicious:1,suspicious:0,undetected:68,harmless:0},
      results:{Bkav:{engine_name:"Bkav",category:"malicious",result:"W32.Malware.91728103"}}
    }}
  } | '"$3")
  result=$(jq -er --arg allow "$1" --arg sha "$sha" -f "$(dirname "$0")/verdict.jq" <<<"$report" 2>/dev/null) || result=blocked
  [[ "$result" == "$2" ]] || { echo "Expected $2, got $result for $3"; exit 1; }
  echo "$result: $3"
}
check false clean '.data.attributes |= (.stats.malicious=0 | .results={})'
check false blocked '.'
check true known-issue '.'
check true blocked '.data.attributes.results.Bkav.engine_name="Other"'
check true blocked '.data.attributes.results.Bkav.result="Other"'
check true blocked '.data.attributes.stats.malicious=2'
check true blocked '.data.attributes.stats.suspicious=1'
check true blocked '.meta.file_info.sha256="other"'
check true blocked '.data.attributes.status="queued"'
check true blocked '.data.attributes.stats.undetected=0'
sha=another
check true blocked '.'
