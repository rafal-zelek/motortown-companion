"""Project a Motor Town RawAssets/CargoChainGraph.json export into the map's allowlist."""
import json
import sys
from pathlib import Path

source = json.loads(Path(sys.argv[1]).read_text())
if source["FormatVersion"] != 1 or len(source["Edges"]) != source["Stats"]["EdgeCountTotal"]:
    raise ValueError("Unsupported or incomplete cargo graph")
classes = {
    a["key"]: [[p["x"], p["y"]] for p in a["instanceLocations"]]
    for a in source["Archetypes"]
}
cargo = {c["key"]: c["type"] for c in source["Cargos"]}
edges = []
for edge in source["Edges"]:
    if edge["filterStatus"] == "Allowed":
        row = [edge["from"], edge["to"], edge["cargo"]]
        if row[0] not in classes or row[1] not in classes or row[2] not in cargo:
            raise ValueError(f"Unresolved edge {row}")
        edges.append(row)
asset = dict(bakedAt=source["BakedAt"], world=source["World"], locations=classes, cargo=cargo, edges=edges)
target = Path(__file__).resolve().parents[1] / "frontend/src/market/cargoChain.json"
target.write_text(json.dumps(asset, separators=(",", ":"), ensure_ascii=False) + "\n")
