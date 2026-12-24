#!/usr/bin/env bash
set -euo pipefail
sha=6301d01d98cd0d63304c6174ef2a046c127cc9436eb17c422712a2823ffb4cb0
check() {
  local report result
  report=$(jq -nc --arg sha "$sha" '{
    meta:{file_info:{sha256:$sha}},
    data:{attributes:{
      status:"completed", stats:{malicious:1,suspicious:0,undetected:68,harmless:0},
      results:{Bkav:{engine_name:"Bkav",category:"malicious",result:"W32.Malware.B29D261D"}}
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
both='.data.attributes |= (.stats.malicious=2 | .results.Symantec={engine_name:"Symantec",category:"malicious",result:"ML.Attribute.HighConfidence"})'
check true known-issue "$both"
check false blocked "$both"
check true blocked "$both | .data.attributes.results.Symantec.result=\"Other\""
check true blocked "$both | .data.attributes.results.Other=.data.attributes.results.Bkav | .data.attributes.stats.malicious=3"
sha=another
check true blocked '.'
