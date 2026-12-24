//go:build phoneintegration

package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestInstallerWindows(t *testing.T) {
	dir, store := t.TempDir(), t.TempDir()
	prev, running := findGame, gameRunning
	defer func() { findGame, gameRunning = prev, running }()
	findGame = func() string { return dir }
	gameRunning = func() bool { return false }
	var m integration
	for _, c := range []struct {
		action string
		off    bool
	}{{"", true}, {"install", false}, {"", false}, {"uninstall", true}, {"", true}, {"install", false}, {"", false}} {
		if err := m.run(store, c.action); err != nil {
			t.Fatal(err)
		}
		_, err := os.Stat(filepath.Join(dir, "dwmapi.dll"))
		if m.Off != c.off || (c.off && !os.IsNotExist(err)) || (!c.off && err != nil) {
			t.Fatal(c, err, m)
		}
		t.Log(c.action, m.Status)
	}
}
