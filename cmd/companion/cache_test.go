package main

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestFileCache(t *testing.T) {
	path := filepath.Join(t.TempDir(), "game.exe")
	stamp := time.Now().Add(-time.Hour)
	write := func(text string, mtime time.Time) {
		t.Helper()
		if err := errors.Join(os.WriteFile(path, []byte(text), 0600), os.Chtimes(path, mtime, mtime)); err != nil {
			t.Fatal(err)
		}
	}
	var c fileCache[string]
	loads := 0
	read := func() string {
		value, err := c.get(path, func(path string) (string, error) {
			loads++
			data, err := os.ReadFile(path)
			return string(data), err
		})
		if err != nil {
			t.Fatal(err)
		}
		return value
	}
	write("one", stamp)
	if read() != "one" || read() != "one" || loads != 1 {
		t.Fatal("not cached", loads)
	}
	write("two", stamp.Add(time.Second))
	if read() != "two" || loads != 2 {
		t.Fatal("same size, new time")
	}
	write("three", stamp.Add(time.Second))
	if read() != "three" || loads != 3 {
		t.Fatal("new size, same time")
	}
	os.Remove(path)
	if _, err := c.get(path, nil); err == nil {
		t.Fatal("missing file served from cache")
	}
	write("four", stamp)
	if _, err := c.get(path, func(string) (string, error) { return "", errors.New("locked") }); err == nil {
		t.Fatal("error hidden")
	}
	if read() != "four" {
		t.Fatal("error cached")
	}
}

func TestBrief(t *testing.T) {
	var b brief[int]
	n := 0
	load := func() int { n++; return n }
	if b.get(time.Hour, load) != 1 || b.get(time.Hour, load) != 1 {
		t.Fatal("not cached")
	}
	b.until = time.Time{}
	if b.get(time.Hour, load) != 2 {
		t.Fatal("not refreshed")
	}
}

func TestSteamLibraries(t *testing.T) {
	root, second := t.TempDir(), t.TempDir()
	escape := func(s string) string { return strings.ReplaceAll(s, `\`, `\\`) }
	vdf := `"libraryfolders" { "0" { "path"		"` + escape(root) + `" } "1" { "path"		"` + escape(second) + `" } "2" { "path" "relative" } "3" { "path" "\\\\server\\share" } }`
	game := func(library string) string { return filepath.Join(library, "steamapps", "common", "Motor Town") }
	want := []string{game(root), game(second)}
	if got := steamGames(root, []byte(vdf)); !slices.Equal(got, want) {
		t.Fatal(got)
	}
	if got := steamGames(root, nil); !slices.Equal(got, want[:1]) {
		t.Fatal(got)
	}
}
