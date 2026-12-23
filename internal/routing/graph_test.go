package routing

import "testing"

func TestJeju(t *testing.T) {
	g := Load()
	for _, n := range g.Nodes {
		for _, e := range n.Edges {
			if e[0] < 0 || e[0] >= len(g.Nodes) {
				t.Fatal(e)
			}
		}
	}
	a := Point{-27019, -116946, 0}
	b := Point{358652, 1422084, 0}
	for _, p := range []Point{a, {100000, 100000, 0}} {
		r := g.Plan(p, b, 0)
		if r == nil || r.Meters < 10000 || r.Minutes < 1 || Distance(r.Points[len(r.Points)-1], b) > 10000 {
			t.Fatal("route", p)
		}
		for i, id := range r.IDs[1:] {
			valid := false
			for _, e := range g.Nodes[r.IDs[i]].Edges {
				if e[0] == id {
					valid = true
				}
			}
			if !valid {
				t.Fatal("wrong way", id)
			}
		}
	}
}
func TestUnreachable(t *testing.T) {
	g := Graph{Nodes: []Node{{XYZ: Point{0, 0, 0}, Edges: [][4]int{{1}}}, {XYZ: Point{3000, 0, 0}}, {XYZ: Point{9000, 0, 0}, Edges: [][4]int{{1}}}}}
	if g.Plan(Point{}, Point{9000, 0, 0}, 0) != nil {
		t.Fatal("crossed a one-way edge")
	}
}
