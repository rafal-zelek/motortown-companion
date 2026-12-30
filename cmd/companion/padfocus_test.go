package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestPadFocus(t *testing.T) {
	old := gameFolders
	defer func() { gameFolders = old }()
	game := t.TempDir()
	d := gpsDataDir(game)
	if err := os.MkdirAll(d, 0700); err != nil {
		t.Fatal(err)
	}
	gameFolders = func() []string { return []string{game} }
	var p padFocus
	now := time.Now()
	p.update(true, now)
	if p.dir != "" {
		t.Fatal("missing mod")
	}
	if err := os.WriteFile(filepath.Join(d, "gamepad.live"), []byte("idle"), 0600); err != nil {
		t.Fatal(err)
	}
	p.update(true, now.Add(time.Second))
	path := filepath.Join(d, "pad.focus")
	if _, err := os.Stat(path); err != nil {
		t.Fatal(err)
	}
	p.update(false, now.Add(2*time.Second))
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("lease survived close")
	}
}
