package main

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/rafal-zelek/motortown-companion/internal/routing"
	"math"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

var canPlaceWaypoint func() bool

// Only maps opened by the launcher on this computer can request a change. The existing game-thread
// extension owns all calls into Unreal. No process writes or installation.
func (s *Server) placeGameTarget(w http.ResponseWriter, r *http.Request) {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	if !net.ParseIP(host).IsLoopback() {
		http.Error(w, "Set in-game waypoints on the host PC.", 403)
		return
	}
	var p []float64
	if json.NewDecoder(r.Body).Decode(&p) != nil || len(p) != 2 {
		http.Error(w, "Invalid destination", 400)
		return
	}
	point := routing.Point{math.Round(p[0]), math.Round(p[1]), 0}
	if point[0] < -1280000 || point[0] >= 920000 || point[1] < -320000 || point[1] >= 1880000 {
		http.Error(w, "Outside Jeju", 400)
		return
	}
	if !s.placement.TryLock() {
		http.Error(w, "Waypoint pending", 409)
		return
	}
	defer s.placement.Unlock()
	s.Lock()
	ready := s.state.GameGPS && s.state.Fix != nil && s.state.Driving && time.Since(s.last) < time.Second
	s.Unlock()
	if !ready || discoverGPS == nil {
		http.Error(w, "Sit in the driver’s seat and check the telemetry connection.", 409)
		return
	}
	best := math.Inf(1)
	for _, n := range s.graph.Nodes {
		if d := routing.Distance(n.XYZ, point); d < best {
			best = d
			point[2] = math.Round(n.XYZ[2])
		}
	}
	if math.IsInf(best, 1) || math.Abs(point[2]) > 100000 {
		http.Error(w, "No road elevation", 400)
		return
	}
	dir := waypointDir()
	if dir == "" {
		http.Error(w, "MTGPS is not ready. Check game integration in the launcher.", 503)
		return
	}
	if err := sendWaypoint(dir, point); err != nil {
		http.Error(w, err.Error(), 409)
		return
	}
	s.Lock()
	s.ignored = nil
	if !s.state.GameRoute {
		s.state.Target = nil
		s.state.Route = nil
		s.state.Arrived = false
		s.state.Unreachable = false
		s.state.Revision++
	}
	s.Unlock()
	w.WriteHeader(http.StatusNoContent)
}

func waypointDir() string {
	if discoverGPS == nil {
		return ""
	}
	dir := ""
	for _, d := range discoverGPS() {
		if strings.TrimSpace(string(fresh(filepath.Join(d, "waypoint.live"), 3*time.Second, 128))) == "ready" {
			if dir != "" {
				return ""
			}
			dir = d
		}
	}
	if dir == "" || canPlaceWaypoint == nil || !canPlaceWaypoint() {
		return ""
	}
	return dir
}

func sendWaypoint(dir string, p routing.Point) error {
	var nonce [14]byte
	rand.Read(nonce[:])
	id := fmt.Sprintf("ce01%x", nonce)
	file := filepath.Join(dir, "waypoint.in")
	tmp := filepath.Join(dir, id+".tmp")
	if _, err := os.Lstat(file); !os.IsNotExist(err) {
		return errors.New("Game command pending")
	}
	line := fmt.Sprintf("%s %d %.0f %.0f %.0f", id, time.Now().Unix(), p[0], p[1], p[2])
	if err := os.WriteFile(tmp, []byte(line), 0600); err != nil {
		return errors.New("Cannot stage waypoint")
	}
	defer os.Remove(tmp)
	if os.Link(tmp, file) != nil {
		return errors.New("Cannot queue waypoint")
	}
	deadline := time.Now().Add(8 * time.Second)
	for time.Now().Before(deadline) {
		time.Sleep(50 * time.Millisecond)
		ack := strings.Fields(string(fresh(filepath.Join(dir, "waypoint.ack"), 10*time.Second, 128)))
		if len(ack) != 2 || ack[0] != id {
			continue
		}
		switch ack[1] {
		case "confirmed":
			return nil
		case "called":
			continue
		default:
			return errors.New("Game did not confirm the marker")
		}
	}
	return errors.New("No marker confirmation from game")
}
