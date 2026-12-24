package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestPadFocus(t *testing.T) {
	old := discoverGPS
	defer func() { discoverGPS = old }()
	d := t.TempDir()
	discoverGPS = func() []string { return []string{d} }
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
