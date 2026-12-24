package main

import (
	"encoding/json"
	"github.com/rafal-zelek/motortown-companion/internal/routing"
	"github.com/rafal-zelek/motortown-companion/internal/telemetry"

	"testing"
	"time"
)

func TestGameFeed(t *testing.T) {
	prev := nativeGPS
	defer func() { nativeGPS = prev }()
	length := 123.
	dest := routing.Point{5, 6, 7}
	route := gameRoute{Native: &length, Dest: &dest}
	route.Points = []routing.Point{{1, 2, 3}, {4, 5, 6}}
	route.IDs = []int{-1, 8}
	available := true
	nativeGPS = func() []gameRoute {
		if !available {
			return nil
		}
		return []gameRoute{route}
	}
	f := &telemetry.Fix{GPSKind: 11, GPSMeters: 123}
	s := Server{state: State{Fix: f}}
	s.syncGame()
	if s.state.GameRoute {
		t.Fatal("enabled by default")
	}
	s.config.GameGPS = true
	s.syncGame()
	if !s.state.GameRoute || s.state.Target[0] != 5 || s.state.Points[1][2] != 6 || s.state.IDs[0] != -1 {
		t.Fatal("import")
	}
	r := nativeGPS()[0]
	if matchGame([]gameRoute{r, r}, f) != nil {
		t.Fatal("ambiguous")
	}
	available = false
	s.syncGame()
	if !s.state.GameRoute {
		t.Fatal("brief gap")
	}
	s.matched = time.Now().Add(-2 * time.Second)
	s.syncGame()
	if s.state.Target != nil {
		t.Fatal("stale")
	}
	available = true
	s.syncGame()
	f.GPSKind = 0
	s.syncGame()
	if s.state.Target != nil {
		t.Fatal("cleared in game")
	}
	f.GPSKind = 1
	f.GPSMeters = 20
	length = 20
	s.syncGame()
	rev := s.state.Revision
	s.syncGame()
	if !s.state.Arrived || s.state.Target != nil || rev != s.state.Revision {
		t.Fatal("reimported arrival")
	}
}

func TestNativeDistanceTieBreak(t *testing.T) {
	var routes []gameRoute
	if err := json.Unmarshal([]byte(`[
 {"native_m":1658.414219,"destination_cm":[178170,79876,-21500],"points_cm":[[1,2,3],[4,5,6]],"node_ids":[-1,8]},
 {"native_m":1659.9,"destination_cm":[180000,79700,-21500],"points_cm":[[1,2,3],[9,9,9]],"node_ids":[-1,9]}
 ]`), &routes); err != nil {
		t.Fatal(err)
	}
	f := &telemetry.Fix{GPSKind: 11, GPSMeters: 1658.4142, Speed: 70}
	if matchGame(routes, f) != &routes[0] {
		t.Fatal("unique exact match lost")
	}
	f.GPSMeters = 1659
	if matchGame(routes, f) != nil {
		t.Fatal("ambiguous distance selected")
	}
}

func TestPriority(t *testing.T) {
	var s Server
	mk := func(slot int, m float64, ai bool) gameRoute {
		return gameRoute{Slot: slot, Native: &m, Dest: &routing.Point{float64(slot) * 500, 0, 0}, AITarget: ai, Route: routing.Route{Points: []routing.Point{{}, {}}, IDs: []int{-1, -1}}}
	}
	job, manual, quest, next := mk(2, 642, false), mk(79, 896, true), mk(0, 125, false), mk(80, 60, false)
	f := &telemetry.Fix{GPSKind: 11, GPSMeters: 896}
	check := func(want string, routes ...gameRoute) {
		t.Helper()
		_, got := s.chooseRoute(routes, f)
		if got != want {
			t.Fatalf("expected %s got %s", want, got)
		}
	}
	check("job", manual, quest, job)
	f.Autopilot = 1
	check("job", job, manual, quest)
	f.Autopilot = 2
	check("autopilot", job, manual, quest)
	f.GPSMeters = 642
	r, _ := s.chooseRoute([]gameRoute{job, manual}, f)
	if r == nil || r.Slot != 79 {
		t.Fatal("UDP overrode AI")
	}
	f.Autopilot = 0
	check("manual", quest, manual, next)
	check("missions", quest)
	check("", next)
	s.ignoreRoute(job.Slot, *job.Dest)
	check("manual", job, manual, quest)
	s.ignoreRoute(manual.Slot, *manual.Dest)
	check("missions", job, manual, quest)
	check("job", mk(43, 300, false), manual, quest)
}
