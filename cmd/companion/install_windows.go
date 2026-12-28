//go:build phoneintegration

package main

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"golang.org/x/sys/windows"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"

	companion "github.com/rafal-zelek/motortown-companion"
	"github.com/rafal-zelek/motortown-companion/internal/gameinstall"
)

const gameDigest = "61874400cacab743400d21cdc7f20afc8f8161a3ebff1a76e75550a14680acb6"

var findGame = func() string {
	found := ""
	for _, d := range discoverGPS() {
		dir := filepath.Clean(filepath.Join(d, "../../.."))
		exe, err := os.Open(filepath.Join(dir, motorTownImage))
		if err != nil {
			continue
		}
		h := sha256.New()
		_, err = io.Copy(h, exe)
		exe.Close()
		digest := fmt.Sprintf("%x", h.Sum(nil))
		if err != nil || (digest != gameDigest && digest != "692521dc247bbfe3a18f2a4ba285a4879b65f37e141e98120769f48937eaa478") {
			continue
		}
		if found != "" {
			return ""
		}
		found = dir
	}
	return found
}

type integration struct {
	Installed bool   `json:"installed"`
	Supported bool   `json:"supported"`
	Running   bool   `json:"running"`
	Status    string `json:"status"`
	Off       bool   `json:"off"`
	Pending   bool   `json:"pending"`
}

func (m *integration) run(store, action string) (err error) {
	store = filepath.Join(store, "integration")
	if err = os.MkdirAll(store, 0700); err != nil {
		return err
	}
	path, err := windows.UTF16PtrFromString(filepath.Join(store, "integration.lock"))
	if err != nil {
		return err
	}
	h, err := windows.CreateFile(path, windows.GENERIC_WRITE, 0, nil, windows.OPEN_ALWAYS, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(h)
	*m = integration{Off: true}
	dir := findGame()
	m.Supported = dir != ""
	if dir == "" {
		return errors.New("Expected one Motor Town Steam installation (build 27589408 or 27623177).")
	}
	i := gameinstall.Installer{Dir: dir, Store: store, Bundle: companion.GameBundle}
	if action == "" {
		err = i.Inspect()
		if errors.Is(err, gameinstall.ErrMissing) {
			m.Status = err.Error()
			return nil
		}
		if err != nil {
			return err
		}
	} else {
		if err = i.Apply(action == "uninstall", gameRunning()); err != nil {
			m.Pending = errors.Is(err, gameinstall.ErrBusy)
			return err
		}
		if action == "uninstall" {
			m.Status = "Game integration removed."
			return nil
		}
	}
	m.Off = false
	m.Installed = true
	m.Status = "UE4SS + MTGPS installed · Set markers on your game GPS."
	return nil
}

var gameRunning = func() bool { return gamePID() != 0 }

func init() {
	setupIntegration = func(mux *http.ServeMux, store string) {
		var mu sync.Mutex
		var state integration
		var requested string
		update := func(action string) {
			requested = action
			if err := state.run(store, action); err != nil {
				log.Print(err)
				state.Status = "Integration failed. Check file permissions."
				state.Supported = false
				if state.Pending {
					state.Status = "Pending · Close Motor Town and leave Companion running."
				} else if errors.Is(err, gameinstall.ErrConflict) || err.Error() == "Expected one Motor Town Steam installation (build 27589408 or 27623177)." {
					state.Status = err.Error()
				}
			}
		}
		update("")
		go func() {
			for range time.Tick(3 * time.Second) {
				mu.Lock()
				if state.Pending && !gameRunning() {
					update(requested)
				}
				mu.Unlock()
			}
		}()
		mux.HandleFunc("/api/integration", func(w http.ResponseWriter, r *http.Request) {
			host, _, _ := net.SplitHostPort(r.RemoteAddr)
			if !net.ParseIP(host).IsLoopback() || r.Header.Get("X-Launcher") != launcherToken {
				http.Error(w, "Local only", 403)
				return
			}
			mu.Lock()
			defer mu.Unlock()
			if r.Method == "POST" {
				if state.Pending {
					http.Error(w, "Pending", 409)
					return
				}
				var action string
				if json.NewDecoder(r.Body).Decode(&action) != nil || action != "install" && action != "uninstall" {
					http.Error(w, "Invalid action", 400)
					return
				}
				update(action)
			} else if r.Method != "GET" {
				w.WriteHeader(405)
				return
			}
			state.Running = gameRunning()
			json.NewEncoder(w).Encode(state)
		})
	}
}
