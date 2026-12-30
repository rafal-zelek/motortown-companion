//go:build phoneintegration

package main

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/rafal-zelek/motortown-companion/internal/localweb"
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

func TestStartDoesNotWaitForGameCheck(t *testing.T) {
	dir := t.TempDir()
	prev, running := findGame, gameRunning
	defer func() { findGame, gameRunning = prev, running }()
	hashed := make(chan struct{})
	findGame = func() (string, bool) { <-hashed; return dir, true }
	gameRunning = func() bool { return false }
	control, err := localweb.NewControl("private")
	if err != nil {
		t.Fatal(err)
	}
	setupIntegration(control, t.TempDir())
	get := func() int {
		r := httptest.NewRequest("GET", "/api/integration", nil)
		r.Header.Set(localweb.TokenHeader, "private")
		w := httptest.NewRecorder()
		control.ServeHTTP(w, r)
		return w.Code
	}
	if code := get(); code != 503 {
		t.Fatal("before the check:", code)
	}
	close(hashed)
	for deadline := time.Now().Add(5 * time.Second); get() != 200; time.Sleep(10 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("check never finished")
		}
	}
}
