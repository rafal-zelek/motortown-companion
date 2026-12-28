"""Generate companyRoads.json from an isolated Jeju dedicated server, build 0.7.21.

Run export-company-roads.lua with the game's Lua plugin in an isolated instance.
Copy ai-nav.tsv and ai-points.tsv from the export directory, then run
python3 scripts/import-company-roads.py ai-nav.tsv ai-points.tsv frontend/src/market/companyRoads.json.
The two-stop classification describes the road network. A specific vehicle's cargo
bed, the company settings, server permissions and live closures are separate.
"""
import csv
import json
import math
import sys
from collections import defaultdict, deque

def read(path):
    with open(path) as f:
        return list(csv.reader(f, delimiter="\t"))

nodes = {}
for i, x, y, z, _, flags, edges in read(sys.argv[1]):
    nodes[int(i)] = (tuple(map(float, (x, y, z))), int(flags),
                     [int(e.split(":")[0]) for e in edges.split(",") if e])
assert len(nodes) > 10000 and all(flags >= 0 for _, flags, _ in nodes.values())
# Only the explicit company restriction is used. Node/edge flags use separate enums.
allowed = {i for i, (_, flags, _) in nodes.items() if not flags & 128}
roads = {i: [j for j in nodes[i][2] if j in allowed] for i in allowed}
# Stop positions are the game's NavDestinationComponent, in absolute centimetres.
# Index local lane nodes conservatively. Ambiguous transitions and distant points
# remain unclassified. The 120 m envelope is a matching bound, not a game rule.
cell = 12000
bins = defaultdict(list)
for i,(xyz,_,_) in nodes.items():
    bins[math.floor(xyz[0]/cell),math.floor(xyz[1]/cell)].append(i)
anchors = {}
blocked = []
for guid,_,_,_,_,_,x,y,z in read(sys.argv[2]):
    pos = tuple(map(float,(x,y,z)))
    if pos == (0,0,0): continue
    bx,by = math.floor(pos[0]/cell),math.floor(pos[1]/cell)
    near = sorted((math.dist(pos,nodes[i][0]),i) for dx in (-1,0,1) for dy in (-1,0,1)
                  for i in bins[bx+dx,by+dy] if math.dist(pos,nodes[i][0]) <= cell)
    if not near: continue
    if all(i not in allowed for _,i in near) and near[0][0] <= 7500:
        blocked.append(guid)
        continue
    closest = [i for distance,i in near if distance <= near[0][0]+1200]
    if near[0][0] <= 7500 and all(i in allowed for i in closest):
        anchors[guid] = closest

# Compress destination sets shared by POIs. Require graph reachability in both
# directions for a repeatable two-stop route. Do not claim a native assignment.
def reachable(start):
    seen = set(start)
    queue = deque(start)
    while queue:
        for j in roads[queue.popleft()]:
            if j not in seen:
                seen.add(j)
                queue.append(j)
    return seen

directed = {}
for guid, start in anchors.items():
    seen = reachable(start)
    directed[guid] = {target for target,stop in anchors.items() if seen.intersection(stop)}
groups = {}
site_groups = {}
for guid in sorted(anchors):
    peers = tuple(sorted(target for target in directed[guid] if guid in directed[target]))
    if peers not in groups:
        groups[peers] = len(groups)
    site_groups[guid] = groups[peers]
# A shared reachability class represents the usual strongly connected island;
# remove duplicated GUID lists by encoding peer groups instead.
index = {}
for peers,i in groups.items():
    pg = sorted({site_groups[target] for target in peers})
    assert sorted(g for g,k in site_groups.items() if k in pg)==list(peers)
    index[i] = pg
result = {"blocked":sorted(blocked),"sites":site_groups,"reachable":[index[i] for i in range(len(groups))]}
with open(sys.argv[3],"w") as f: json.dump(result,f,separators=(",",":"),sort_keys=True);f.write("\n")
print("blocked",len(blocked),"mapped",len(anchors),"destination sets",len(groups))
