# Accept reviewed findings only for this exact v1.0.0 Windows binary.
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
       $sha == "6301d01d98cd0d63304c6174ef2a046c127cc9436eb17c422712a2823ffb4cb0" and
       $s.malicious == ($hits | length) and $s.malicious > 0 and
       ($hits | map(.engine_name) | unique | length) == $s.malicious and
       all($hits[]; .category == "malicious" and
         ((.engine_name == "Bkav" and .result == "W32.Malware.B29D261D") or
          (.engine_name == "Symantec" and .result == "ML.Attribute.HighConfidence")))
  then "known-issue"
  else error("VirusTotal detection outside approved policy")
  end
end
