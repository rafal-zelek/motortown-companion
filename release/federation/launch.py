"""Start the existing checkpoint entrypoint with mtpm's managed feature flags."""

import json
import os
from pathlib import Path
import sys


def main():
    if len(sys.argv) < 2:
        raise SystemExit("usage: python3 mtpm-launch.py COMMAND [ARGUMENT ...]")
    root = Path(__file__).resolve().parent
    try:
        values = json.loads((root / "mtpm-production-export.json").read_text(encoding="utf-8"))
        if not isinstance(values, dict):
            raise ValueError("expected an object")
        env = os.environ.copy()
        for key in ("resume", "auto_repair"):
            value = values[key]
            if type(value) is not bool:
                raise ValueError(f"{key} must be a boolean")
            env["MT_ENABLE_" + key.upper()] = "1" if value else "0"
    except (OSError, ValueError, KeyError) as error:
        raise SystemExit(f"cannot load managed production-export settings: {error}") from None
    os.chdir(root)
    os.execve(sys.executable, [sys.executable, str(root / "checkpoint-entrypoint.py"), *sys.argv[1:]], env)


if __name__ == "__main__":
    main()
