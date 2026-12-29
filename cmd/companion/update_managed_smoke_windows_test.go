//go:build phoneintegration && localgametest

package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestApplyRequestedLocalTestUpdate(t *testing.T) {
	if os.Getenv("MT_UPDATE_MANAGED_TEST") != "1" {
		t.Skip()
	}
	base, e := os.UserConfigDir()
	if e != nil {
		t.Fatal(e)
	}
	store := filepath.Join(base, "MotorTownCompanion")
	if _, e = os.Stat(filepath.Join(store, "integration", "managed.json")); e != nil {
		t.Fatal(e)
	}
	if gameRunning() {
		t.Fatal("close game first")
	}
	var m integration
	if e = m.run(store, "install"); e != nil {
		t.Fatal(e)
	}
	if e = m.run(store, ""); e != nil || !m.Installed {
		t.Fatal(e, m.Status)
	}
	t.Log(m.Status)
}
