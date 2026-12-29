package routing

import "testing"

func TestSplitBaselineJejuRoute(t *testing.T) {
	route := Load().Plan(Point{-27019, -116946, 0}, Point{358652, 1422084, 0}, 0)
	if route == nil {
		t.Fatal("baseline route is unreachable")
	}
	if route.Meters != 23429 || route.Minutes != 18 || len(route.IDs) != 401 || len(route.Points) != 401 {
		t.Fatalf("got %d m, %d min, %d node IDs and %d points", route.Meters, route.Minutes, len(route.IDs), len(route.Points))
	}
	if route.IDs[0] != 11027 || route.IDs[len(route.IDs)-1] != 4301 {
		t.Fatalf("baseline route endpoints changed: %d to %d", route.IDs[0], route.IDs[len(route.IDs)-1])
	}
}
