"""Validate the shared effective settings and conventional environment fallback."""

import importlib.util
import json
import os
from pathlib import Path
import tempfile
from unittest.mock import patch


def verify(directory):
    source = Path(__file__).resolve().parents[1] / "checkpoint-entrypoint.py"
    spec = importlib.util.spec_from_file_location("checkpoint_entrypoint", source)
    wrapper = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(wrapper)
    with patch.dict(os.environ, {"MT_ENABLE_RESUME": "1"}):
        assert wrapper.effective_config(directory)["resume"] is True
        settings = directory / "mtmod/config/rafal.production-export.json"
        settings.parent.mkdir(parents=True)
        for resume, repair in ((True, False), (False, True)):
            settings.write_text(json.dumps({"features": {"resume": resume, "auto_repair": repair},
                "config": {"auto_repair": {"threshold": 0.1}}}), encoding="utf-8-sig")
            assert wrapper.effective_config(directory) == {"resume": resume, "auto_repair": repair}
        for invalid in ("true", None, 1):
            settings.write_text(json.dumps({"features": {"resume": invalid, "auto_repair": False}}))
            try:
                wrapper.effective_config(directory)
            except ValueError:
                pass
            else:
                raise AssertionError("invalid boolean accepted")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as work:
        verify(Path(work).resolve())
    print("Shared effective settings and conventional fallback passed")
