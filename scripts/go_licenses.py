"""Write the licenses of the Go modules in MotorTownCompanion.exe to THIRD_PARTY.txt.

Run after changing go.mod: python3 scripts/go_licenses.py
"""
import json
import os
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
START = "Go modules in MotorTownCompanion.exe\n"

listed = subprocess.run(["go", "list", "-deps", "-f", "{{with .Module}}{{if not .Main}}{\"path\":\"{{.Path}}\",\"version\":\"{{.Version}}\",\"dir\":{{printf \"%q\" .Dir}}}{{end}}{{end}}", "./cmd/companion"],
                        cwd=ROOT, env=dict(os.environ, GOOS="windows", GOARCH="amd64"), check=True, capture_output=True, text=True).stdout
modules = {m["path"]: m for m in map(json.loads, filter(None, listed.splitlines()))}
texts: dict[str, list[str]] = {}
for path, module in sorted(modules.items()):
    files = sorted(f for f in Path(module["dir"]).iterdir() if f.is_file() and re.match(r"(licen[cs]e|copying|notice|patents)\b", f.name, re.I))
    if not any(re.match(r"licen[cs]e|copying", f.name, re.I) for f in files):
        raise SystemExit(f"{path} has no license file")
    for file in files:
        text = file.read_text(encoding="utf-8").replace("\r\n", "\n").strip("\n")
        # The Apache license differs only in its appendix and indentation.
        text = re.sub(r"\n +APPENDIX: How to apply the Apache License.*", "", text, flags=re.S) if "Apache License" in text[:200] else text
        texts.setdefault(text, []).append(f"{path}@{module['version']}")

target = ROOT / "THIRD_PARTY.txt"
before = target.read_text(encoding="utf-8").split(START)[0]
sections = ["\n".join(sorted(set(names))) + "\n\n" + text + "\n" for text, names in texts.items()]
target.write_text(before + START + "\n" + ("\n" + "-" * 72 + "\n\n").join(sections), encoding="utf-8")
print(f"{len(modules)} modules, {len(texts)} texts")
