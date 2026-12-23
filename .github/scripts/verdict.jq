# Accept a single reviewed finding only for this exact v1.0.0 Windows binary.
.data.attributes as $a |
$a.stats as $s |
if ($a.status != "completed" or .meta.file_info.sha256 != $sha or
    ($a.results | type) != "object" or
    ([$s.undetected, $s.harmless, $s.malicious, $s.suspicious] |
      all(type == "number" and . >= 0 and . == floor) | not) or
    $s.undetected + $s.harmless < 1 or $s.suspicious != 0)
then error("Missing, mismatched or suspicious analysis")
else
  [$a.results[] | select(.category == "malicious" or .category == "suspicious")] as $hits |
  if $s.malicious == 0 and ($hits | length) == 0 then "clean"
  elif $allow == "true" and
       $sha == "773c2a459f7a2b3455ae2eed3775eba137155e2bc1f4427a5b28efebc70702a1" and
       $s.malicious == 1 and ($hits | length) == 1 and
       $hits[0].engine_name == "Bkav" and $hits[0].category == "malicious" and
       $hits[0].result == "W32.Malware.91728103"
  then "known-issue"
  else error("VirusTotal detection outside approved policy")
  end
end
