package main

import (
	"github.com/rafal-zelek/motortown-companion/internal/routing"
	"github.com/rafal-zelek/motortown-companion/internal/telemetry"
	"testing"
	"time"
)

func TestDriving(t *testing.T) {
	var s Server
	now := time.Now()
	if s.driving(now) {
		t.Fatal("no sample")
	}
	s.state.Fix = &telemetry.Fix{}
	s.last = now
	if !s.driving(now.Add(990 * time.Millisecond)) {
		t.Fatal("stationary car hidden")
	}
	if s.driving(now.Add(time.Second)) {
		t.Fatal("stale car visible")
	}
	s.last = now.Add(2 * time.Second)
	if !s.driving(s.last) {
		t.Fatal("failed to resume")
	}
}

func TestArrival(t *testing.T) {
	dest := &routing.Point{1, 2, 0}
	s := Server{state: State{Fix: &telemetry.Fix{}, Target: dest}}
	s.applyRoute(dest, nil)
	if !s.state.Unreachable || s.state.Target != dest {
		t.Fatal("unreachable cleared")
	}
	s.applyRoute(dest, &routing.Route{Meters: 25})
	if s.state.Target != dest || s.state.Arrived {
		t.Fatal("25 m cleared")
	}
	s.applyRoute(&routing.Point{1, 2, 0}, &routing.Route{Meters: 0})
	if s.state.Target != dest || s.state.Revision != 2 {
		t.Fatal("stale route cleared new target")
	}
	s.applyRoute(dest, &routing.Route{Meters: 24})
	if s.state.Target != nil || s.state.Route != nil || !s.state.Arrived || s.state.Revision != 3 {
		t.Fatal("arrival")
	}
}

func TestGameModeReplacesOldLocalRoute(t *testing.T) {
	old := &routing.Point{115193, 113797, 0}
	s := Server{state: State{Fix: &telemetry.Fix{}, Target: old, Route: &routing.Route{Meters: 3381}}}
	s.setGameGPS(true)
	s.applyRoute(old, &routing.Route{Meters: 3400})
	if !s.state.GameGPS || s.state.Target != nil || s.state.Route != nil || s.state.Revision != 1 {
		t.Fatal("previous route survived")
	}
	s.state.GameRoute = true
	s.state.Target = &routing.Point{-76686, 63139, -6100}
	s.state.Route = &routing.Route{Meters: 1311}
	s.setGameGPS(true)
	if !s.state.GameRoute || s.state.Meters != 1311 {
		t.Fatal("repeat save lost game route")
	}
	s.setGameGPS(false)
	if s.state.Target != nil || s.state.Route != nil || s.state.GameRoute {
		t.Fatal("game route leaked into local mode")
	}
}
