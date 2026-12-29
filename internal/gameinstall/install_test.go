package gameinstall

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func bundle(t *testing.T, version string) []byte {
	t.Helper()
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	for _, f := range files {
		w, err := z.Create(f)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = w.Write([]byte(version + f)); err != nil {
			t.Fatal(err)
		}
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}
func TestLifecycle(t *testing.T) {
	i := Installer{t.TempDir(), t.TempDir(), bundle(t, "A")}
	check := func(version string) {
		t.Helper()
		for _, f := range files {
			b, err := os.ReadFile(filepath.Join(i.Dir, f))
			if version == "" && os.IsNotExist(err) {
				continue
			}
			if err != nil || string(b) != version+f {
				t.Fatalf("%s %v", f, err)
			}
		}
	}
	if !errors.Is(i.Apply(false, true), ErrBusy) {
		t.Fatal("busy")
	}
	check("")
	if err := i.Apply(false, false); err != nil {
		t.Fatal(err)
	}
	check("A")
	if err := i.Apply(false, true); err != nil {
		t.Fatal(err)
	}
	i.Bundle = bundle(t, "B")
	if err := i.Apply(false, false); err != nil {
		t.Fatal(err)
	}
	check("B")
	for _, f := range files {
		b, err := os.ReadFile(filepath.Join(i.Store, "backup", sum([]byte("A"+f))))
		if err != nil || string(b) != "A"+f {
			t.Fatal("backup", f)
		}
	}
	if !errors.Is(i.Apply(true, true), ErrBusy) {
		t.Fatal("busy uninstall")
	}
	if err := i.Apply(true, false); err != nil {
		t.Fatal(err)
	}
	check("")
	if err := i.Apply(false, false); err != nil {
		t.Fatal(err)
	}
	check("B")
}
func TestConflictAndRollback(t *testing.T) {
	i := Installer{t.TempDir(), t.TempDir(), bundle(t, "A")}
	p := filepath.Join(i.Dir, "dwmapi.dll")
	if err := os.WriteFile(p, []byte("existing"), 0600); err != nil {
		t.Fatal(err)
	}
	if !errors.Is(i.Apply(false, false), ErrConflict) {
		t.Fatal("foreign proxy")
	}
	if err := os.Remove(p); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p+".companion-new", nil, 0600); err != nil {
		t.Fatal(err)
	}
	if i.Apply(false, false) == nil {
		t.Fatal("collision")
	}
	for _, f := range files {
		if _, err := os.Stat(filepath.Join(i.Dir, f)); !os.IsNotExist(err) {
			t.Fatal("rollback", f)
		}
	}
}

func TestLegacyUpdateChangesPathsAndProtectsModifiedFiles(t *testing.T) {
	i := Installer{t.TempDir(), t.TempDir(), bundle(t, "A")}
	if e := i.Apply(false, false); e != nil {
		t.Fatal(e)
	}
	r, e := LoadRecord(i.Store)
	if e != nil {
		t.Fatal(e)
	}
	retired := "ue4ss/Mods/MTGPS/Scripts/old.lua"
	live := filepath.Join(i.Dir, retired)
	if e = os.WriteFile(live, []byte("legacy"), 0600); e != nil {
		t.Fatal(e)
	}
	r.Files[retired] = sum([]byte("legacy"))
	legacy, _ := json.Marshal(r.Files)
	if e = os.WriteFile(filepath.Join(i.Store, "managed.json"), legacy, 0600); e != nil {
		t.Fatal(e)
	}
	i.Bundle = bundle(t, "B")
	if !errors.Is(i.Inspect(), ErrUpdate) {
		t.Fatal("missing update")
	}
	if e = i.Apply(false, false); e != nil {
		t.Fatal(e)
	}
	if _, e = os.Stat(live); !os.IsNotExist(e) {
		t.Fatal("obsolete file retained")
	}
	r, e = LoadRecord(i.Store)
	if e != nil || r.Root != i.Dir || r.Version != 1 {
		t.Fatal(r, e)
	}
	file := filepath.Join(i.Dir, "dwmapi.dll")
	if e = os.WriteFile(file, []byte("custom"), 0600); e != nil {
		t.Fatal(e)
	}
	var issue *FileIssue
	if e = i.Apply(true, false); !errors.As(e, &issue) || issue.Path != file {
		t.Fatal(e)
	}
	data, _ := os.ReadFile(file)
	if string(data) != "custom" {
		t.Fatal("removed foreign file")
	}
}

func TestReinstallAlongsideRuntimeOutput(t *testing.T) {
	i := Installer{t.TempDir(), t.TempDir(), bundle(t, "A")}
	for _, name := range []string{"ue4ss/UE4SS.log", "ue4ss/Mods/MTGPS/gamepad.live", "ue4ss/Mods/MTGPS/graph.json", "ue4ss/Mods/MTGPS/native.result", "ue4ss/Mods/MTGPS/route.json", "ue4ss/Mods/MTGPS/waypoint.ack", "ue4ss/Mods/MTGPS/waypoint.live"} {
		path := filepath.Join(i.Dir, name)
		if e := os.MkdirAll(filepath.Dir(path), 0755); e != nil {
			t.Fatal(e)
		}
		if e := os.WriteFile(path, []byte("existing"), 0600); e != nil {
			t.Fatal(e)
		}
	}
	if e := i.Inspect(); !errors.Is(e, ErrMissing) {
		t.Fatal(e)
	}
	if e := i.Apply(false, false); e != nil {
		t.Fatal(e)
	}
	if e := i.Apply(true, false); e != nil {
		t.Fatal(e)
	}
	if b, e := os.ReadFile(filepath.Join(i.Dir, "ue4ss", "UE4SS.log")); e != nil || string(b) != "existing" {
		t.Fatal(e)
	}
	path := filepath.Join(i.Dir, "ue4ss", "Mods", "other.lua")
	if e := os.WriteFile(path, []byte("foreign"), 0600); e != nil {
		t.Fatal(e)
	}
	var issue *FileIssue
	if e := i.Inspect(); !errors.As(e, &issue) || issue.Path != path {
		t.Fatal(e)
	}
}
