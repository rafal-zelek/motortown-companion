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
	findGame = func() (string, bool) { return dir, true }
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

func TestRemoveRecordedInstallAfterSteamUpdate(t *testing.T) {
	dir, store := t.TempDir(), t.TempDir()
	prev, running := findGame, gameRunning
	defer func() { findGame, gameRunning = prev, running }()
	findGame = func() (string, bool) { return dir, true }
	gameRunning = func() bool { return false }
	var m integration
	if err := m.run(store, "install"); err != nil {
		t.Fatal(err)
	}
	findGame = func() (string, bool) { return "", false }
	if err := m.run(store, ""); err == nil || !m.Removable || m.Supported {
		t.Fatal(m, err)
	}
	if err := m.run(store, "uninstall"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "dwmapi.dll")); !os.IsNotExist(err) {
		t.Fatal(err)
	}
}

func TestUnverifiedBuildWarnsAndAllowsExperimentalInstall(t *testing.T) {
	dir, store := t.TempDir(), t.TempDir()
	prev, running := findGame, gameRunning
	defer func() { findGame, gameRunning = prev, running }()
	findGame = func() (string, bool) { return dir, false }
	gameRunning = func() bool { return false }
	var m integration
	if err := m.run(store, ""); err != nil || !m.Unverified || m.Supported {
		t.Fatal(err, m)
	}
	if err := m.run(store, "install"); err == nil {
		t.Fatal("normal install accepted")
	}
	if err := m.run(store, "experimental"); err != nil || !m.Installed || !m.Unverified {
		t.Fatal(err, m)
	}
	if err := m.run(store, "uninstall"); err != nil || m.Removable {
		t.Fatal(err, m)
	}
}
