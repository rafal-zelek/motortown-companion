package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// gpsMod is the Federation mod in mod/ that connects the game to Companion.
const gpsMod = "rafal.gps-integration"

// minGPSProtocol is the oldest protocol of the mod's data folder that Companion
// understands. Raise it together with protocol in mod/main.lua when the files
// or their content change.
const minGPSProtocol = 1

// gpsStatus is status.json, which the mod writes every second.
type gpsStatus struct {
	Protocol   int    `json:"protocol"`
	ModVersion string `json:"modVersion"`
	// GameBuild is the Steam build, or "unknown-<PE timestamp>" for an exe the
	// mod was not tested on. An older mod leaves it empty there.
	GameBuild string `json:"gameBuild"`
	State     string `json:"state"` // "ready" or "notReady"
	Reason    string `json:"reason"`
}

func gpsDataDir(game string) string { return filepath.Join(game, "mtmod", "data", gpsMod) }

func gpsDataDirs() []string {
	var dirs []string
	for _, game := range gameFolders() {
		dirs = append(dirs, gpsDataDir(game))
	}
	return dirs
}

// readGPSStatus returns nil if the mod is not running.
func readGPSStatus(game string) *gpsStatus {
	file := filepath.Join(gpsDataDir(game), "status.json")
	for range 3 {
		var status gpsStatus
		if json.Unmarshal(fresh(file, 3*time.Second, 1024), &status) == nil {
			return &status
		}
		// The mod may be writing the file right now.
		time.Sleep(20 * time.Millisecond)
	}
	return nil
}

// problem says why the mod cannot set a waypoint, or is nil.
func (s *gpsStatus) problem() error {
	switch {
	case s == nil:
		return errors.New("GPS Integration is not running. Restart Motor Town. If that does not help, repair the mod under Mods in the launcher.")
	case s.Protocol < minGPSProtocol:
		return fmt.Errorf("GPS Integration %s is too old. Update it under Mods in the launcher.", s.ModVersion)
	case s.State == "ready":
		return nil
	}
	reason := map[string]string{
		"no-session":  "enter the map first",
		"wrong-build": "it does not support your version of the game",
	}[s.Reason]
	// "pattern-miss-<function>", "pattern-ambiguous-<function>": the mod looks for
	// the game's functions by their code, and this version of the game changed one.
	if strings.HasPrefix(s.Reason, "pattern-") {
		reason = "this version of the game changed what it uses (" + s.Reason + "); it needs an update"
	}
	if reason == "" {
		reason = s.Reason
	}
	return fmt.Errorf("GPS Integration is not ready: %s.", reason)
}

// waypointDir returns the data folder of the running, ready mod.
func waypointDir() (string, error) {
	installed, ready := false, ""
	var problem error
	for _, game := range gameFolders() {
		if _, err := os.Stat(filepath.Join(game, "mtmod", "mods", gpsMod)); err != nil {
			continue
		}
		installed = true
		status := readGPSStatus(game)
		if err := status.problem(); err != nil {
			// A mod that answers says more than one that is silent.
			if problem == nil || status != nil {
				problem = err
			}
			continue
		}
		if ready != "" {
			return "", errors.New("Motor Town is running from two folders.")
		}
		ready = gpsDataDir(game)
	}
	switch {
	case !installed:
		return "", errors.New("GPS Integration is not installed. Install it under Mods in the launcher.")
	case ready == "":
		return "", problem
	case canPlaceWaypoint == nil || !canPlaceWaypoint():
		return "", errors.New("Companion can't read the game's navigation yet. Sit in the driver’s seat and try again.")
	}
	return ready, nil
}
