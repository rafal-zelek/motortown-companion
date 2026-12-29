"""Check the mtpm launcher's environment, command arguments and invalid settings."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def verify(directory):
    launcher = directory / "mtpm-launch.py"
    source = Path(__file__).resolve().parents[2] / "release/federation/launch.py"
    shutil.copyfile(source, launcher)
    stub = directory / "checkpoint-entrypoint.py"
    stub.write_text(
        'import json, os, sys\n'
        'print(json.dumps([os.getcwd(), os.getenv("MT_ENABLE_RESUME"), '
        'os.getenv("MT_ENABLE_AUTO_REPAIR"), sys.argv[1:]]))\n',
    )
    settings = directory / "mtpm-production-export.json"
    env = dict(os.environ, MT_ENABLE_RESUME="0", MT_ENABLE_AUTO_REPAIR="1")
    for resume, repair in ((True, False), (False, True)):
        settings.write_text(json.dumps({"resume": resume, "auto_repair": repair, "unrelated": 42}))
        out = subprocess.check_output([sys.executable, launcher, "fake game command", "--arg"], env=env)
        assert json.loads(out) == [str(directory), str(int(resume)), str(int(repair)), ["fake game command", "--arg"]]
    settings.write_text('{"resume":"true","auto_repair":false}')
    invalid = subprocess.run([sys.executable, launcher, "unused"], capture_output=True)
    assert invalid.returncode != 0 and b"resume must be a boolean" in invalid.stderr


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as work:
        verify(Path(work).resolve())
