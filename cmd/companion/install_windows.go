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
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"time"

	companion "github.com/rafal-zelek/motortown-companion"
	"github.com/rafal-zelek/motortown-companion/internal/gameinstall"
	"github.com/rafal-zelek/motortown-companion/internal/localweb"
)

const gameDigest = "61874400cacab743400d21cdc7f20afc8f8161a3ebff1a76e75550a14680acb6"

var gameDigests fileCache[string]

func hashFile(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	_, err = io.Copy(h, f)
	return fmt.Sprintf("%x", h.Sum(nil)), err
}

var findGame = func() (string, bool) {
	verified := false
	found := ""
	for _, d := range discoverGPS() {
		dir := filepath.Clean(filepath.Join(d, "../../.."))
		digest, err := gameDigests.get(filepath.Join(dir, motorTownImage), hashFile)
		if err != nil {
			continue
		}
		if found != "" {
			return "", false
		}
		found = dir
		verified = digest == gameDigest || digest == "692521dc247bbfe3a18f2a4ba285a4879b65f37e141e98120769f48937eaa478"
	}
	return found, verified
}

type integration struct {
	Unverified bool                   `json:"unverified"`
	Update     bool                   `json:"update"`
	Removable  bool                   `json:"removable"`
	Issue      *gameinstall.FileIssue `json:"issue,omitempty"`
	Installed  bool                   `json:"installed"`
	Supported  bool                   `json:"supported"`
	Running    bool                   `json:"running"`
	Status     string                 `json:"status"`
	Off        bool                   `json:"off"`
	Pending    bool                   `json:"pending"`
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
	dir, verified := findGame()
	m.Unverified = dir != "" && !verified
	m.Supported = verified
	rec, e := gameinstall.LoadRecord(store)
	if e != nil {
		return e
	}
	if rec.Root != "" && (dir == "" || action == "uninstall") {
		dir = rec.Root
	}
	if dir == "" && len(rec.Files) > 0 {
		// Older receipts stored hashes only. Identify a single library by a matching managed file.
		for _, gps := range discoverGPS() {
			candidate := filepath.Clean(filepath.Join(gps, "../../.."))
			matched := false
			for name, hash := range rec.Files {
				data, err := os.ReadFile(filepath.Join(candidate, filepath.FromSlash(name)))
				if err == nil && fmt.Sprintf("%x", sha256.Sum256(data)) == hash {
					matched = true
					break
				}
			}
			if matched {
				if dir != "" {
					return errors.New("Multiple Steam libraries match the installation record.")
				}
				dir = candidate
			}
		}
	}
	m.Removable = len(rec.Files) > 0 && dir != ""
	if dir == "" {
		return errors.New("Expected one Motor Town Steam installation (build 27589408 or 27623177).")
	}
	if m.Unverified && action == "install" {
		return errors.New("Choose experimental installation to continue on this build.")
	}
	if !m.Supported && !m.Unverified && action != "uninstall" {
		return errors.New("Game build unavailable for installation. The recorded integration can be removed.")
	}
	i := gameinstall.Installer{Dir: dir, Store: store, Bundle: companion.GameBundle}
	if action == "" {
		err = i.Inspect()
		if errors.Is(err, gameinstall.ErrUpdate) {
			m.Update = true
			m.Status = err.Error()
			return nil
		}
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
			m.Removable = false
			m.Status = "Game integration removed."
			return nil
		}
	}
	m.Off = false
	m.Installed = true
	m.Removable = true
	m.Status = "UE4SS + MTGPS installed · Set markers on your game GPS."
	return nil
}

var gameRunning = func() bool { return gamePID() != 0 }

func init() {
	setupIntegration = func(control *localweb.Control, store string) {
		// work serializes changes to the game files. mu guards what clients see,
		// so they never wait for hashing or copying.
		var work, mu sync.Mutex
		var state *integration
		var requested string
		show := func(w http.ResponseWriter) {
			mu.Lock()
			current := state
			mu.Unlock()
			if current == nil {
				http.Error(w, "Checking game files", http.StatusServiceUnavailable)
				return
			}
			view := *current
			view.Running = gameRunning()
			json.NewEncoder(w).Encode(view)
		}
		// The caller holds work. A published state never changes.
		update := func(action string) {
			requested = action
			next := integration{Off: true}
			if err := next.run(store, action); err != nil {
				log.Print(err)
				next.Status = err.Error()
				errors.As(err, &next.Issue)
				next.Supported = false
				if next.Pending {
					next.Status = "Pending · Close Motor Town and leave Companion running."
				}
			}
			mu.Lock()
			state = &next
			mu.Unlock()
		}
		// Hashing the game takes seconds on a slow disk.
		go func() {
			work.Lock()
			if state == nil {
				update("")
			}
			work.Unlock()
			for range time.Tick(3 * time.Second) {
				work.Lock()
				if state.Pending && !gameRunning() {
					update(requested)
				}
				work.Unlock()
			}
		}()
		control.HandleFunc("GET /api/integration", func(w http.ResponseWriter, r *http.Request) { show(w) })
		control.HandleFunc("POST /api/integration", func(w http.ResponseWriter, r *http.Request) {
			var action string
			if json.NewDecoder(r.Body).Decode(&action) != nil || action != "install" && action != "experimental" && action != "uninstall" && action != "recheck" && action != "folder" {
				http.Error(w, "Invalid action", 400)
				return
			}
			work.Lock()
			defer work.Unlock()
			if state != nil && state.Pending {
				http.Error(w, "Pending", 409)
				return
			}
			switch action {
			case "recheck":
				update("")
			case "folder":
				if state == nil || state.Issue == nil {
					http.Error(w, "No reported path", 400)
					return
				}
				if err := exec.Command("explorer.exe", filepath.Dir(state.Issue.Path)).Start(); err != nil {
					http.Error(w, "Cannot open folder", 500)
					return
				}
			default:
				update(action)
			}
			show(w)
		})
	}
}
