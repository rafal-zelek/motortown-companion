package main

import (
	"errors"
	"fmt"
	"github.com/rafal-zelek/motortown-companion/internal/routing"
	"github.com/rafal-zelek/motortown-companion/internal/telemetry"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
)

var nativeGPS func() []gameRoute

// gameFolders lists where the game would be in each local Steam library. Set by
// the Windows build, or by a flag in others.
var gameFolders func() []string

var libraryPath = regexp.MustCompile(`"path"\s+"([^"]+)"`)

// steamGames lists where the game would be in each library of libraryfolders.vdf.
func steamGames(root string, vdf []byte) []string {
	paths := []string{root}
	for _, m := range libraryPath.FindAllSubmatch(vdf, -1) {
		path := strings.ReplaceAll(string(m[1]), `\\`, `\`)
		if !strings.EqualFold(filepath.Clean(path), filepath.Clean(root)) {
			paths = append(paths, path)
		}
	}
	var dirs []string
	for _, path := range paths {
		if filepath.IsAbs(path) && !strings.HasPrefix(path, `\\`) {
			dirs = append(dirs, filepath.Join(path, "steamapps", "common", "Motor Town"))
		}
	}
	return dirs
}

const gameProgram = "MotorTown/Binaries/Win64/MotorTown-Win64-Shipping.exe"

// findGame returns the only game folder that holds the game.
func findGame() (string, error) {
	if gameFolders == nil {
		return "", errors.New("Mods can be installed only on the PC with Motor Town.")
	}
	found := ""
	for _, dir := range gameFolders() {
		if info, err := os.Stat(filepath.Join(dir, filepath.FromSlash(gameProgram))); err != nil || !info.Mode().IsRegular() {
			continue
		}
		if found != "" {
			return "", fmt.Errorf("Motor Town is installed twice, in %s and %s. Uninstall one copy in Steam.", found, dir)
		}
		found = dir
	}
	if found == "" {
		return "", errors.New("Companion can't find Motor Town in your Steam libraries.")
	}
	return found, nil
}

type gameRoute struct {
	Slot     int  `json:"slot"`
	AITarget bool `json:"aiTarget"`
	routing.Route
	Native *float64       `json:"native_m"`
	Dest   *routing.Point `json:"destination_cm"`
}

func fresh(path string, age time.Duration, limit int64) []byte {
	st, err := os.Stat(path)
	if err != nil || !st.Mode().IsRegular() || st.Size() > limit {
		return nil
	}
	dt := time.Since(st.ModTime())
	if dt < -100*time.Millisecond || dt > age {
		return nil
	}
	b, _ := os.ReadFile(path)
	return b
}

// UDP distance identifies the minimap selection, not necessarily the AI target.
func matchGame(routes []gameRoute, f *telemetry.Fix) *gameRoute {
	tolerance := math.Min(25, 1+f.Speed/3.6*.35)
	var match, exact *gameRoute
	n, m := 0, 0
	for i := range routes {
		r := &routes[i]
		if r.Native == nil || *r.Native < 0 || r.Dest == nil || len(r.Points) < 2 || len(r.Points) != len(r.IDs) {
			continue
		}
		delta := math.Abs(*r.Native - f.GPSMeters)
		if delta < tolerance {
			match = r
			n++
		}
		if delta < .05 {
			exact = r
			m++
		}
	}
	if m == 1 {
		return exact
	}
	if n == 1 {
		return match
	}
	return nil
}

// Build 27589408: the manual queue starts at 79. Only its first
// segment starts at the car. Slot 0 is the quest controller fallback.
const firstManual = 79

func (s *Server) ignoreRoute(slot int, dest routing.Point) {
	if s.ignored == nil {
		s.ignored = make(map[int]routing.Point)
	}
	s.ignored[slot] = dest
}

func (s *Server) chooseRoute(routes []gameRoute, f *telemetry.Fix) (*gameRoute, string) {
	var job, manual, quest, ai *gameRoute
	minimap := matchGame(routes, f)
	for i := range routes {
		r := &routes[i]
		if r.Native == nil || r.Dest == nil || len(r.Points) < 2 || len(r.IDs) != len(r.Points) {
			continue
		}
		if old, ok := s.ignored[r.Slot]; ok {
			if routing.Distance(old, *r.Dest) < 100 {
				continue
			}
			delete(s.ignored, r.Slot)
		}
		if f.Autopilot == 2 && r.AITarget && (ai == nil || r == minimap) {
			ai = r
		}
		switch {
		case r.Slot == 0:
			quest = r
		case r.Slot == firstManual:
			manual = r
		case r.Slot > 0 && r.Slot < firstManual:
			// Prefer the game's choice within a tier, then native descending order.
			if job == nil || r == minimap || (job != minimap && r.Slot > job.Slot) {
				job = r
			}
		}
	}
	if ai != nil {
		return ai, "autopilot"
	}
	if f.Autopilot == 2 && minimap != nil && (minimap == manual || minimap == quest || minimap == job) {
		return minimap, "minimap"
	}
	if job != nil {
		return job, "job"
	}
	if manual != nil {
		return manual, "manual"
	}
	if quest != nil {
		return quest, "missions"
	}
	return nil, ""
}

func (s *Server) clearGame() {
	if s.state.GameRoute {
		s.state.GameRoute = false
		s.state.RouteSource = ""
		s.state.RouteSlot = 0
		s.state.Target = nil
		s.state.Route = nil
		s.state.Revision++
	}
}
func (s *Server) syncGame() {
	s.Lock()
	if !s.state.GameGPS || nativeGPS == nil || s.state.Fix == nil {
		s.Unlock()
		return
	}
	fix := s.state.Fix
	revision := s.state.Revision
	s.Unlock()
	var routes []gameRoute
	if fix.GPSKind != 0 || fix.Autopilot == 2 {
		routes = nativeGPS()
	}
	s.Lock()
	defer s.Unlock()
	if s.state.Revision != revision || s.state.Fix == nil || s.state.GPSKind != fix.GPSKind || s.state.Autopilot != fix.Autopilot {
		return
	}
	if fix.GPSKind == 0 && fix.Autopilot != 2 {
		s.ignored = nil
		s.clearGame()
		return
	}
	r, source := s.chooseRoute(routes, fix)
	if r == nil {
		if time.Since(s.matched) > 1500*time.Millisecond {
			s.clearGame()
		}
		return
	}
	s.matched = time.Now()
	r.Meters = int(math.Round(*r.Native))
	if s.state.GameRoute && s.state.RouteSlot == r.Slot && s.state.RouteSource == source && *s.state.Target == *r.Dest && s.state.Meters == r.Meters && slices.Equal(s.state.Points, r.Points) && slices.Equal(s.state.IDs, r.IDs) {
		return
	}
	// ETA is local. Preserve every native vertex and node ID.
	seconds := 0.
	for i := 1; i < len(r.Points); i++ {
		speed := 1000.
		if id := r.IDs[i]; id >= 0 && id < len(s.graph.Nodes) {
			speed = max(250, s.graph.Nodes[id].Speed)
		}
		seconds += routing.Distance(r.Points[i-1], r.Points[i]) / speed
	}
	r.Minutes = int(math.Ceil(seconds / 60))
	s.state.Target = r.Dest
	s.applyRoute(r.Dest, &r.Route)
	s.state.GameRoute = !s.state.Arrived
	if s.state.Arrived {
		s.ignoreRoute(r.Slot, *r.Dest)
		s.state.RouteSource = ""
		s.state.RouteSlot = 0
	} else {
		s.state.RouteSource = source
		s.state.RouteSlot = r.Slot
	}
}
