package gameinstall

import (
	"archive/zip"
	"bytes"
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
