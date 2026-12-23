package routing

import (
	"container/heap"
	_ "embed"
	"encoding/json"
	"math"
	"slices"
)

//go:embed maps/jeju.json
var Map []byte

type Point [3]float64
type Node struct {
	XYZ   Point
	Speed float64
	Edges [][4]int // destination, game cost, length in cm, manoeuvre flags
}
type Graph struct{ Nodes []Node }

func Load() Graph {
	var g Graph
	if err := json.Unmarshal(Map, &g); err != nil {
		panic(err)
	}
	return g
}
func Distance(a, b Point) float64 { return math.Hypot(a[0]-b[0], a[1]-b[1]) }

type candidate struct {
	id             int
	cost, priority float64
}
type queue []candidate

func (q queue) Len() int           { return len(q) }
func (q queue) Less(i, j int) bool { return q[i].priority < q[j].priority }
func (q queue) Swap(i, j int)      { q[i], q[j] = q[j], q[i] }
func (q *queue) Push(v any)        { *q = append(*q, v.(candidate)) }
func (q *queue) Pop() any          { n := len(*q) - 1; v := (*q)[n]; *q = (*q)[:n]; return v }

type Route struct {
	Points  []Point `json:"points_cm"`
	IDs     []int   `json:"node_ids"`
	Meters  int     `json:"meters"`
	Minutes int     `json:"minutes"`
}

// A* on directed lanes. Seed nearby lanes so a disconnected driveway does not
// block routing. Traversal cost is distance plus a penalty for U-turns.
func (g Graph) Plan(from, to Point, yaw float64) *Route {
	n := len(g.Nodes)
	cost := make([]float64, n)
	prev := make([]int, n)
	start, end := math.Inf(1), math.Inf(1)
	for i, node := range g.Nodes {
		cost[i] = math.Inf(1)
		prev[i] = -1
		if len(node.Edges) > 0 {
			start = min(start, Distance(from, node.XYZ))
		}
		end = min(end, Distance(to, node.XYZ))
	}
	if start > 100000 || end > 100000 {
		return nil
	}
	q := queue{}
	for i, node := range g.Nodes {
		d := Distance(from, node.XYZ)
		if d > start+1800 || len(node.Edges) == 0 {
			continue
		}
		b := g.Nodes[node.Edges[0][0]].XYZ
		angle := math.Atan2(b[1]-node.XYZ[1], b[0]-node.XYZ[0])
		cost[i] = 2*d + 1500*(1-math.Cos(angle-yaw))
		heap.Push(&q, candidate{i, cost[i], cost[i] + Distance(node.XYZ, to)})
	}
	for len(q) > 0 {
		c := heap.Pop(&q).(candidate)
		i := c.id
		if c.cost > cost[i] {
			continue
		}
		node := g.Nodes[i]
		if Distance(node.XYZ, to) <= end+1200 {
			path := []int{}
			for j := i; j != -1; j = prev[j] {
				path = append(path, j)
			}
			slices.Reverse(path)
			r := &Route{IDs: path}
			seconds, cm := 0., 0.
			last := from
			for _, j := range path {
				next := g.Nodes[j]
				d := Distance(last, next.XYZ)
				cm += d
				seconds += d / max(250, next.Speed)
				r.Points = append(r.Points, next.XYZ)
				last = next.XYZ
			}
			r.Meters = int(math.Round(cm / 100))
			r.Minutes = int(math.Ceil(seconds / 60))
			return r
		}
		for _, e := range node.Edges {
			j := e[0]
			b := g.Nodes[j].XYZ
			next := c.cost + max(float64(e[2]), Distance(node.XYZ, b))
			if e[3]&64 != 0 {
				next += 5000
			}
			if next < cost[j] {
				cost[j] = next
				prev[j] = i
				heap.Push(&q, candidate{j, next, next + Distance(b, to)})
			}
		}
	}
	return nil
}
