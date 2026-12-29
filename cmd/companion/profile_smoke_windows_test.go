//go:build phoneintegration && localgametest

package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestInstalledSteamBuildDetected(t *testing.T) {
	dir, _ := findGame()
	if dir == "" {
		t.Fatal("expected to detect installed Steam build 27623177")
	}
	t.Log(dir)
}

func TestLiveLocalPlayerNavigation(t *testing.T) {
	if gamePID() == 0 {
		t.Skip("game is not running")
	}
	if !canPlaceWaypoint() {
		t.Skip("local player navigation is not initialized")
	}
	t.Log("validated local player, navigation owner and destination array")
}

func TestInspectCurrentReinstall(t *testing.T) {
	base, e := os.UserConfigDir()
	if e != nil {
		t.Fatal(e)
	}
	var m integration
	if e = m.run(filepath.Join(base, "MotorTownCompanion"), ""); e != nil || m.Issue != nil || !m.Supported {
		t.Fatal(e, m)
	}
	t.Log(m.Status)
}
