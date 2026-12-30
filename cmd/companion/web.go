package main

import (
	"encoding/json"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/gorilla/websocket"
	companion "github.com/rafal-zelek/motortown-companion"
	"github.com/rafal-zelek/motortown-companion/internal/localweb"
	"github.com/rafal-zelek/motortown-companion/internal/routing"
)

var webFiles = func() http.Handler {
	files, err := fs.Sub(companion.Web, "web")
	if err != nil {
		panic(err)
	}
	return http.FileServerFS(files)
}()

func (s *Server) servers(profiles *profileStore, control *localweb.Control) (lan, launcher *http.Server) {
	// The map reads the operator's Market API, whose origin can change while the
	// page is open.
	return localweb.NewServer(s.mapHandler(profiles), "http:", "https:"), localweb.NewServer(control.Handler(webFiles, http.HandlerFunc(s.live)))
}

// mapHandler is the whole LAN listener: the map, its data and the shared
// destination. Anything else belongs to the control listener.
func (s *Server) mapHandler(profiles *profileStore) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", webFiles)
	mux.HandleFunc("GET /THIRD_PARTY.txt", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, companion.Web, "THIRD_PARTY.txt")
	})
	mux.HandleFunc("GET /jeju.json", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Write(routing.Map)
	})
	mux.HandleFunc("GET /api/live", s.live)
	mux.HandleFunc("GET /api/market-profile", profiles.active)
	mux.Handle("POST /api/target", localweb.JSON(localweb.DefaultBody, http.HandlerFunc(s.setTarget)))
	mux.Handle("POST /api/game-target", localweb.RequireToken("X-Waypoint", s.waypoint, "Choose Open map in the launcher on the game PC to set in-game waypoints.",
		localweb.JSON(localweb.DefaultBody, http.HandlerFunc(s.placeGameTarget))))
	return mux
}

func (s *Server) setTarget(w http.ResponseWriter, r *http.Request) {
	var p []float64
	if json.NewDecoder(r.Body).Decode(&p) != nil || p != nil && (len(p) != 2 || p[0] < -1280000 || p[0] > 920000 || p[1] < -320000 || p[1] > 1880000) {
		http.Error(w, "Select a point on Jeju", 400)
		return
	}
	s.Lock()
	defer s.Unlock()
	if p != nil && s.state.GameGPS {
		http.Error(w, "Set the waypoint from the map on the game PC.", http.StatusConflict)
		return
	}
	if s.state.GameRoute {
		s.ignoreRoute(s.state.RouteSlot, *s.state.Target)
		s.clearGame()
	}
	s.state.Arrived = false
	s.state.Unreachable = false
	s.state.Target = nil
	s.state.Route = nil
	s.state.Revision++
	if p != nil {
		s.state.Target = &routing.Point{p[0], p[1], 0}
	}
}

// The default upgrader accepts only browsers whose Origin equals the Host,
// and localweb.AllowHost has already checked the Host.
var upgrader websocket.Upgrader

func (s *Server) live(w http.ResponseWriter, r *http.Request) {
	ws, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer ws.Close()
	tick := time.NewTicker(100 * time.Millisecond)
	defer tick.Stop()
	revision := -1
	for range tick.C {
		s.Lock()
		a := s.state
		s.Unlock()
		if a.Revision == revision {
			a.Route = nil
		}
		revision = a.Revision
		ws.SetWriteDeadline(time.Now().Add(4 * time.Second))
		if ws.WriteJSON(a) != nil {
			return
		}
	}
}

// registerSettings adds the receiver settings to the launcher API.
func (s *Server) registerSettings(control *localweb.Control, file string, links []string) {
	control.HandleFunc("GET /api/settings", func(w http.ResponseWriter, r *http.Request) {
		s.Lock()
		defer s.Unlock()
		json.NewEncoder(w).Encode(map[string]any{"gameAvailable": discoverGPS != nil, "udp": s.config, "links": links, "listening": s.conn != nil})
	})
	control.HandleFunc("POST /api/settings", func(w http.ResponseWriter, r *http.Request) {
		var next Settings
		if json.NewDecoder(r.Body).Decode(&next) != nil {
			http.Error(w, "Invalid settings", 400)
			return
		}
		if err := s.listen(next); err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
		b, _ := json.Marshal(next)
		if os.MkdirAll(filepath.Dir(file), 0700) != nil || os.WriteFile(file, b, 0600) != nil {
			log.Print("could not save ", file)
			http.Error(w, "Listening, but could not save settings", 500)
		}
	})
}
