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

// useGame makes dir the only game folder, with the GPS mod in it.
func useGame(t *testing.T) (game, data string) {
	t.Helper()
	oldFolders, oldGate := gameFolders, canPlaceWaypoint
	t.Cleanup(func() { gameFolders, canPlaceWaypoint = oldFolders, oldGate })
	game = t.TempDir()
	data = gpsDataDir(game)
	for _, dir := range []string{data, filepath.Join(game, "mtmod", "mods", gpsMod)} {
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	gameFolders = func() []string { return []string{game} }
	canPlaceWaypoint = func() bool { return true }
	return game, data
}

func writeStatus(t *testing.T, data, status string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(data, "status.json"), []byte(status), 0600); err != nil {
		t.Fatal(err)
	}
}

const readyStatus = `{"protocol":1,"modVersion":"1.1.0","gameBuild":"27623177","state":"ready","reason":""}`

func TestWaypointNeedsReadyMod(t *testing.T) {
	game, data := useGame(t)
	check := func(want string) {
		t.Helper()
		dir, err := waypointDir()
		if want == "" && (err != nil || dir != data) || want != "" && (err == nil || !strings.Contains(err.Error(), want)) {
			t.Fatalf("got %q, %v; want %q", dir, err, want)
		}
	}
	check("not running")
	writeStatus(t, data, readyStatus)
	check("")
	canPlaceWaypoint = func() bool { return false }
	check("navigation")
	canPlaceWaypoint = func() bool { return true }
	old := time.Now().Add(-10 * time.Second)
	os.Chtimes(filepath.Join(data, "status.json"), old, old)
	check("not running")
	writeStatus(t, data, `{"protocol":0,"modVersion":"1.0.0","state":"ready"}`)
	check("1.0.0 is too old")
	writeStatus(t, data, `{"protocol":1,"state":"notReady","reason":"wrong-build"}`)
	check("does not support your version")
	writeStatus(t, data, `{"protocol":1,"state":"notReady","reason":"no-session"}`)
	check("enter the map")
	writeStatus(t, data, `{"protocol":1,"state":"notReady","reason":"bad-nav"}`)
	check("bad-nav")
	os.RemoveAll(filepath.Join(game, "mtmod", "mods"))
	check("not installed")
}

func TestFindGame(t *testing.T) {
	old := gameFolders
	defer func() { gameFolders = old }()
	one, two, empty := t.TempDir(), t.TempDir(), t.TempDir()
	for _, dir := range []string{one, two} {
		program := filepath.Join(dir, filepath.FromSlash(gameProgram))
		os.MkdirAll(filepath.Dir(program), 0700)
		if err := os.WriteFile(program, []byte("MZ"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	gameFolders = func() []string { return []string{empty, two} }
	if dir, err := findGame(); dir != two || err != nil {
		t.Fatal(dir, err)
	}
	for _, dirs := range [][]string{{empty}, {one, two}} {
		gameFolders = func() []string { return dirs }
		if dir, err := findGame(); err == nil {
			t.Fatal("picked", dir)
		}
	}
}

// A phone sets, replaces and clears the destination while the game runs.
func TestPhoneSetsGameWaypoint(t *testing.T) {
	_, dir := useGame(t)
	writeStatus(t, dir, readyStatus)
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
