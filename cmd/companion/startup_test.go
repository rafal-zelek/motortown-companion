package main

import (
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/rafal-zelek/motortown-companion/internal/jsonfile"
)

func TestLoadSettings(t *testing.T) {
	defaults := Settings{Bind: "0.0.0.0", Port: 33330}
	file := filepath.Join(t.TempDir(), "config", "settings.json")
	if got, notice := loadSettings(file, defaults); got != defaults || notice != "" {
		t.Fatal("first start", got, notice)
	}
	want := Settings{Bind: "127.0.0.1", Port: 4000, Source: "192.0.2.1"}
	if err := jsonfile.Save(file, want); err != nil {
		t.Fatal(err)
	}
	if got, notice := loadSettings(file, defaults); got != want || notice != "" {
		t.Fatal("saved", got, notice)
	}
	// A type error must not leave half of the file applied.
	for _, broken := range []string{"", `{"bind":"192.0.2.9","port":`, `{"bind":"192.0.2.9","port":"x"}`} {
		os.WriteFile(file, []byte(broken), 0600)
		got, notice := loadSettings(file, defaults)
		if got != defaults || !strings.Contains(notice, file+".corrupt") {
			t.Fatal(broken, got, notice)
		}
		if kept, err := os.ReadFile(file + ".corrupt"); err != nil || string(kept) != broken {
			t.Fatal("old file lost", err)
		}
		if got, notice = loadSettings(file, defaults); got != defaults || notice != "" {
			t.Fatal("second start", got, notice)
		}
	}
	os.Mkdir(file, 0700)
	if got, notice := loadSettings(file, defaults); got != defaults || notice == "" {
		t.Fatal("unreadable", got, notice)
	}
}

func TestSaveJSONKeepsOldFileOnError(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "settings.json")
	if err := jsonfile.Save(file, 1); err != nil {
		t.Fatal(err)
	}
	if err := jsonfile.Save(file, func() {}); err == nil {
		t.Fatal("encoded a function")
	}
	if data, _ := os.ReadFile(file); strings.TrimSpace(string(data)) != "1" {
		t.Fatal(string(data))
	}
	if files, _ := os.ReadDir(dir); len(files) != 1 {
		t.Fatal("temporary file left", files)
	}
}

func TestListenRetryWaitsForPort(t *testing.T) {
	busy, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	address := busy.Addr().String()
	if _, err := listenRetry(address, 0); err == nil {
		t.Fatal("shared a busy port")
	}
	time.AfterFunc(300*time.Millisecond, func() { busy.Close() })
	next, err := listenRetry(address, 10*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	next.Close()
}

func TestRotatingLog(t *testing.T) {
	path := filepath.Join(t.TempDir(), "logs", "companion.log")
	l := &rotatingLog{path: path, limit: 100}
	if err := l.open(); err != nil {
		t.Fatal(err)
	}
	line := strings.Repeat("x", 39) + "\n"
	for range 5 {
		if n, err := l.Write([]byte(line)); n != 40 || err != nil {
			t.Fatal(n, err)
		}
	}
	l.file.Close()
	size := func(path string) int64 {
		info, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		return info.Size()
	}
	if size(path) != 40 || size(path+".1") != 80 {
		t.Fatal(size(path), size(path+".1"))
	}
	// A restart appends to the same file.
	l = &rotatingLog{path: path, limit: 100}
	if err := l.open(); err != nil {
		t.Fatal(err)
	}
	l.Write([]byte(line))
	l.file.Close()
	if size(path) != 80 {
		t.Fatal(size(path))
	}
}
