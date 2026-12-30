package main

import (
	"github.com/rafal-zelek/motortown-companion/internal/routing"
	"github.com/rafal-zelek/motortown-companion/internal/telemetry"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestWaypointHandoff(t *testing.T) {
	dir := t.TempDir()
	in := filepath.Join(dir, "waypoint.in")
	ack := filepath.Join(dir, "waypoint.ack")
	done := make(chan error, 1)
	go func() { done <- sendWaypoint(dir, routing.Point{123, -456, 8}) }()
	for i := 0; i < 100; i++ {
		data, err := os.ReadFile(in)
		if err != nil {
			time.Sleep(time.Millisecond * 10)
			continue
		}
		f := strings.Fields(string(data))
		if len(f) != 5 || len(f[0]) != 32 || !strings.HasPrefix(f[0], "ce01") || strings.Join(f[2:], " ") != "123 -456 8" {
			t.Fatal(f)
		}
		if sendWaypoint(dir, routing.Point{}) == nil {
			t.Fatal("overwritten pending command")
		}
		os.WriteFile(ack, []byte("other confirmed"), 0600)
		select {
		case <-done:
			t.Fatal("foreign ack")
		case <-time.After(150 * time.Millisecond):
		}
		os.WriteFile(ack, []byte(f[0]+" confirmed"), 0600)
		if err := <-done; err != nil {
			t.Fatal(err)
		}
		return
	}
	t.Fatal("missing request")
}

func TestWaypointRequiresValidatedLocalNavigation(t *testing.T) {
	oldDiscover, oldGate := discoverGPS, canPlaceWaypoint
	defer func() { discoverGPS, canPlaceWaypoint = oldDiscover, oldGate }()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "waypoint.live"), []byte("ready"), 0600); err != nil {
		t.Fatal(err)
	}
	discoverGPS = func() []string { return []string{dir} }
	canPlaceWaypoint = func() bool { return false }
	if waypointDir() != "" {
		t.Fatal("unvalidated navigation accepted")
	}
	canPlaceWaypoint = func() bool { return true }
	if waypointDir() != dir {
		t.Fatal("local navigation blocked")
	}
}

// A phone sets, replaces and clears the destination while the game runs.
func TestPhoneSetsGameWaypoint(t *testing.T) {
	oldDiscover, oldGate := discoverGPS, canPlaceWaypoint
	defer func() { discoverGPS, canPlaceWaypoint = oldDiscover, oldGate }()
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "waypoint.live"), []byte("ready"), 0600)
	discoverGPS = func() []string { return []string{dir} }
	canPlaceWaypoint = func() bool { return true }
	s := &Server{graph: routing.Load(), last: time.Now().Add(time.Hour)}
	s.state.GameGPS = true
	s.state.Fix = &telemetry.Fix{Driving: true}
	handler := s.mapHandler(&profileStore{})
	post := func(path, body string) int {
		r := httptest.NewRequest("POST", path, strings.NewReader(body))
		r.RemoteAddr = "192.168.1.42:5000"
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w.Code
	}
	for _, path := range []string{"/api/game-target", "/api/target"} {
		done := make(chan int, 1)
		go func() { done <- post(path, "[1000,2000]") }()
		in := filepath.Join(dir, "waypoint.in")
		var command []string
		for deadline := time.Now().Add(3 * time.Second); len(command) != 5; time.Sleep(5 * time.Millisecond) {
			if time.Now().After(deadline) {
				t.Fatal("no command for the game from ", path)
			}
			data, _ := os.ReadFile(in)
			command = strings.Fields(string(data))
		}
		if command[2] != "1000" || command[3] != "2000" {
			t.Fatal(command)
		}
		os.Remove(in)
		os.WriteFile(filepath.Join(dir, "waypoint.ack"), []byte(command[0]+" confirmed"), 0600)
		if code := <-done; code != 204 {
			t.Fatal(path, code)
		}
	}
	s.state.GameRoute, s.state.RouteSlot, s.state.Target = true, firstManual, &routing.Point{1000, 2000, 0}
	if code := post("/api/target", "null"); code != 200 || s.state.Target != nil || s.state.GameRoute {
		t.Fatal("not cleared", code)
	}
}
