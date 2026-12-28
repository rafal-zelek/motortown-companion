// Package gameinstall owns only a fixed set of verified mod files.
package gameinstall

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"os"
	"path/filepath"
	"slices"
)

var files = []string{
	"ue4ss/LICENSE", "ue4ss/Mods/shared/UEHelpers/UEHelpers.lua",
	"ue4ss/UE4SS-settings.ini", "ue4ss/Mods/mods.txt",
	"ue4ss/Mods/MTGPS/Scripts/main.lua", "ue4ss/Mods/MTGPS/Scripts/MTNav.dll",
	"ue4ss/UE4SS.dll", "dwmapi.dll",
}

type Installer struct {
	Dir, Store string
	Bundle     []byte
}

var ErrConflict = errors.New("Existing mod files differ. No changes made.")
var ErrBusy = errors.New("Close Motor Town to finish.")

func sum(b []byte) string { return fmt.Sprintf("%x", sha256.Sum256(b)) }

var ErrMissing = errors.New("Install UE4SS and MTGPS to set markers on your game GPS.")

func (i Installer) Inspect() error                   { return i.apply(false, false, true) }
func (i Installer) Apply(remove, running bool) error { return i.apply(remove, running, false) }
func (i Installer) apply(remove, running, inspect bool) error {
	z, err := zip.NewReader(bytes.NewReader(i.Bundle), int64(len(i.Bundle)))
	if err != nil || len(z.File) != len(files) {
		return errors.New("invalid bundle")
	}
	root, err := os.OpenRoot(i.Dir)
	if err != nil {
		return err
	}
	defer root.Close()
	if err = os.MkdirAll(i.Store, 0700); err != nil {
		return err
	}
	manifest := filepath.Join(i.Store, "managed.json")
	prev := map[string]string{}
	if data, e := os.ReadFile(manifest); e == nil {
		if json.Unmarshal(data, &prev) != nil || len(prev) != len(files) {
			return ErrConflict
		}
	} else if !os.IsNotExist(e) {
		return e
	}
	type change struct {
		name          string
		before, after []byte
	}
	var work []change
	// Track directories created by this transaction for rollback only.
	var created []string
	for _, dir := range []string{"ue4ss", "ue4ss/Mods", "ue4ss/Mods/shared", "ue4ss/Mods/shared/UEHelpers", "ue4ss/Mods/MTGPS", "ue4ss/Mods/MTGPS/Scripts"} {
		info, e := root.Lstat(dir)
		if os.IsNotExist(e) {
			created = append(created, dir)
		} else if e != nil || !info.IsDir() {
			return ErrConflict
		}
	}
	hashes := map[string]string{}
	for _, name := range files {
		entry, e := z.Open(name)
		if e != nil {
			return e
		}
		want, e := io.ReadAll(entry)
		entry.Close()
		if e != nil {
			return e
		}
		hashes[name] = sum(want)
		f := filepath.FromSlash(name)
		info, e := root.Lstat(f)
		var old []byte
		if e == nil {
			if !info.Mode().IsRegular() || info.Size() > 64<<20 {
				return ErrConflict
			}
			old, e = root.ReadFile(f)
			if e != nil {
				return e
			}
			if !bytes.Equal(old, want) && sum(old) != prev[name] {
				return ErrConflict
			}
		} else if !os.IsNotExist(e) {
			return e
		}
		if remove {
			want = nil
		}
		if !bytes.Equal(old, want) {
			work = append(work, change{f, old, want})
		}
	}
	if len(work) > 0 {
		if running {
			return ErrBusy
		}
		// Do not complete or remove a foreign, partially matching loader.
		if len(prev) == 0 && len(work) != len(files) {
			return ErrConflict
		}
		if len(prev) == 0 && !remove {
			if _, e := root.Lstat("ue4ss"); !os.IsNotExist(e) {
				return ErrConflict
			}
		}
	}
	if inspect {
		if len(work) > 0 {
			return ErrMissing
		}
		return nil
	}
	if remove {
		// Unload the proxy first, install it last.
		slices.Reverse(work)
	}
	for _, c := range work {
		if c.before == nil {
			continue
		}
		path := filepath.Join(i.Store, "backup", sum(c.before))
		if err = os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			return err
		}
		if err = os.WriteFile(path, c.before, 0600); err != nil {
			return err
		}
	}
	write := func(name string, b []byte) error {
		if b == nil {
			return root.Remove(name)
		}
		if err := root.MkdirAll(filepath.Dir(name), 0755); err != nil {
			return err
		}
		tmp := name + ".companion-new"
		file, e := root.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if e != nil {
			return e
		}
		defer root.Remove(tmp)
		_, e = file.Write(b)
		closeErr := file.Close()
		if e != nil {
			return e
		}
		if closeErr != nil {
			return closeErr
		}
		return root.Rename(tmp, name)
	}
	undo := func(n int, failure error) error {
		for j := n - 1; j >= 0; j-- {
			failure = errors.Join(failure, write(work[j].name, work[j].before))
		}
		for _, d := range slices.Backward(created) {
			_ = root.Remove(d)
		}
		return failure
	}
	for j, c := range work {
		if err = write(c.name, c.after); err != nil {
			return undo(j, err)
		}
	}
	if !remove && !maps.Equal(prev, hashes) {
		data, _ := json.Marshal(hashes)
		if err = os.WriteFile(manifest+".new", data, 0600); err == nil {
			err = os.Rename(manifest+".new", manifest)
		}
		if err != nil {
			return undo(len(work), err)
		}
	}
	return nil
}
