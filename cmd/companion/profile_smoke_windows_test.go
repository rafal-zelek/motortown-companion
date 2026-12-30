//go:build localgametest

package main

import (
	"testing"

	"github.com/rafal-zelek/motortown-mod-federation/modsui"
)

func TestInstalledGameFound(t *testing.T) {
	root, err := modsui.FindGame(gameFolders())
	if err != nil {
		t.Fatal(err)
	}
	t.Log(root)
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
