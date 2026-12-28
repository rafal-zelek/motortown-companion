package main

import (
	"github.com/rafal-zelek/motortown-companion/internal/routing"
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
