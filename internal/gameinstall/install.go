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
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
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
	if err != nil || len(z.File) == 0 {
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
	record, err := LoadRecord(i.Store)
	if err != nil {
		return err
	}
	if record.Root != "" && !strings.EqualFold(filepath.Clean(i.Dir), filepath.Clean(record.Root)) {
		return errors.New("Integration belongs to " + record.Root)
	}
	prev := record.Files
	catalog := map[string]*zip.File{}
	names := []string{}
	for _, entry := range z.File {
		if !assetName(entry.Name) || catalog[entry.Name] != nil {
			return errors.New("invalid bundle path")
		}
		catalog[entry.Name] = entry
		if !remove {
			names = append(names, entry.Name)
		}
	}
	for name := range prev {
		if remove || catalog[name] == nil {
			names = append(names, name)
		}
	}
	slices.Sort(names)
	// Install the loader last and remove it first.
	if at := slices.Index(names, "dwmapi.dll"); at >= 0 {
		names = append(slices.Delete(names, at, at+1), "dwmapi.dll")
	}
	if remove && len(prev) == 0 {
		return nil
	}
	foreign := func(name string) error {
		return &FileIssue{Path: filepath.Join(i.Dir, filepath.FromSlash(name)), Advice: "Ownership or contents differ. Back up this item and review it before retrying.", Cause: ErrConflict}
	}
	type change struct {
		name          string
		before, after []byte
	}
	var work []change
	// Track directories created by this transaction for rollback only.
	var created []string
	parents := map[string]bool{}
	for _, name := range names {
		for dir := filepath.Dir(filepath.FromSlash(name)); dir != "."; dir = filepath.Dir(dir) {
			parents[dir] = true
		}
	}
	for _, dir := range slices.Sorted(maps.Keys(parents)) {
		info, e := root.Lstat(dir)
		if os.IsNotExist(e) {
			created = append(created, dir)
		} else if e != nil || !info.IsDir() {
			return foreign(dir)
		}
	}
	hashes := map[string]string{}
	ownedPresent := false
	for _, name := range names {
		var want []byte
		if entry := catalog[name]; entry != nil && !remove {
			reader, e := entry.Open()
			if e != nil {
				return e
			}
			want, e = io.ReadAll(reader)
			reader.Close()
			if e != nil {
				return e
			}
			hashes[name] = sum(want)
		}
		f := filepath.FromSlash(name)
		info, e := root.Lstat(f)
		var old []byte
		if e == nil {
			if !info.Mode().IsRegular() || info.Size() > 64<<20 {
				return foreign(name)
			}
			old, e = root.ReadFile(f)
			if e != nil {
				return e
			}
			if _, owned := prev[name]; owned {
				ownedPresent = true
			}
			if sum(old) != prev[name] {
				return foreign(name)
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
		if len(prev) == 0 && len(work) != len(names) {
			return foreign("ue4ss")
		}
		if len(prev) == 0 && !remove {
			if _, e := root.Lstat("ue4ss"); !os.IsNotExist(e) {
				err := fs.WalkDir(root.FS(), "ue4ss", func(name string, entry fs.DirEntry, err error) error {
					if err != nil {
						return err
					}
					if !entry.IsDir() && !(entry.Type().IsRegular() && runtimeOutput(name)) {
						return foreign(name)
					}
					return nil
				})
				if err != nil {
					return err
				}
			}
		}
	}
	if len(prev) == 0 && len(work) == 0 {
		return foreign("ue4ss")
	}
	if inspect {
		if ownedPresent && (len(work) > 0 || !maps.Equal(prev, hashes)) {
			return ErrUpdate
		}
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
			failure := undo(j, err)
			advice := "Close the game, check file permissions and retry. Review this path if the problem persists."
			if remove && prev[c.name] != "" {
				if data, e := root.ReadFile(c.name); e == nil && sum(data) == prev[c.name] {
					advice = "This file still matches the installed copy. You can remove this file manually, then recheck."
				}
			}
			return &FileIssue{Path: filepath.Join(i.Dir, c.name), Advice: advice + " " + failure.Error(), Cause: failure}
		}
	}
	if remove {
		if err = os.Remove(manifest); err != nil && !os.IsNotExist(err) {
			return undo(len(work), err)
		}
	} else if record.Version != 1 || !maps.Equal(prev, hashes) {
		data, _ := json.Marshal(Record{Version: 1, Root: i.Dir, Files: hashes})
		if err = os.WriteFile(manifest+".new", data, 0600); err == nil {
			err = os.Rename(manifest+".new", manifest)
		}
		if err != nil {
			return undo(len(work), err)
		}
	}
	return nil
}

// Diagnostic output survives uninstall and may coexist with a fresh install.
// Only recognize inert files, never scripts, commands, settings or libraries.
func runtimeOutput(name string) bool {
	switch name {
	case "ue4ss/UE4SS.log", "ue4ss/Mods/MTGPS/gamepad.live", "ue4ss/Mods/MTGPS/graph.json",
		"ue4ss/Mods/MTGPS/native.result", "ue4ss/Mods/MTGPS/route.json", "ue4ss/Mods/MTGPS/waypoint.ack", "ue4ss/Mods/MTGPS/waypoint.live":
		return true
	}
	return false
}
