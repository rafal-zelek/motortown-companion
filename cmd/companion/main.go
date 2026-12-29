package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"github.com/gorilla/websocket"
	companion "github.com/rafal-zelek/motortown-companion"
	"github.com/rafal-zelek/motortown-companion/internal/routing"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
)

var settingsToken string
var setupIntegration func(*http.ServeMux, string)
var phoneMain func(string, func(time.Time) bool)

func main() {
	root, err := os.UserConfigDir()
	if err != nil {
		log.Fatal(err)
	}
	file := filepath.Join(root, "MotorTownCompanion", "settings.json")
	if path := os.Getenv("COMPANION_CONFIG"); path != "" {
		file = path
	}
	c := Settings{Bind: "0.0.0.0", Port: 33330}
	if b, err := os.ReadFile(file); err == nil {
		if err = json.Unmarshal(b, &c); err != nil {
			log.Fatal(err)
		}
	}
	web := "0.0.0.0:33331"
	launch := false
	if phoneMain == nil {
		flag.StringVar(&c.Bind, "bind", c.Bind, "UDP address")
		flag.IntVar(&c.Port, "port", c.Port, "UDP port")
		flag.StringVar(&c.Source, "source", c.Source, "Game IPv4 filter")
		flag.StringVar(&web, "http", web, "HTTP address")
		flag.BoolVar(&launch, "open", true, "Open the default browser")
		flag.Parse()
	}
	listener, err := net.Listen("tcp4", web)
	for i := 0; err != nil && phoneMain != nil && i < 20; i++ {
		time.Sleep(100 * time.Millisecond)
		listener, err = net.Listen("tcp4", web)
	}
	if err != nil {
		log.Fatal(err)
	}
	host := listener.Addr().(*net.TCPAddr)
	var links []string
	addrs, _ := net.InterfaceAddrs()
	for _, a := range addrs {
		v, ok := a.(*net.IPNet)
		if !ok || v.IP.To4() == nil || !v.IP.IsPrivate() && !v.IP.IsLoopback() {
			continue
		}
		if !host.IP.IsUnspecified() && !host.IP.Equal(v.IP) {
			continue
		}
		link := fmt.Sprintf("http://%s:%d/", v.IP, host.Port)
		if v.IP.IsLoopback() {
			links = append([]string{link}, links...)
		} else {
			links = append(links, link)
		}
	}
	if len(links) == 0 {
		log.Fatal("Select a local or private HTTP address")
	}
	s := Server{graph: routing.Load()}
	if err := s.listen(c); err != nil {
		s.config = c
		log.Print(err)
	}
	go s.run()
	mux := http.NewServeMux()
	registerMarketProfiles(mux, filepath.Join(filepath.Dir(file), "market-profiles.json"))
	if setupIntegration != nil {
		setupIntegration(mux, filepath.Dir(file))
	}
	files, _ := fs.Sub(companion.Web, "web")
	mux.Handle("/", http.FileServer(http.FS(files)))
	mux.HandleFunc("GET /THIRD_PARTY.txt", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, companion.Web, "THIRD_PARTY.txt")
	})
	mux.HandleFunc("GET /jeju.json", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Write(routing.Map)
	})
	settingsMux := http.NewServeMux()
	settingsMux.HandleFunc("GET /api/settings", func(w http.ResponseWriter, r *http.Request) {
		s.Lock()
		defer s.Unlock()
		json.NewEncoder(w).Encode(map[string]any{"gameAvailable": discoverGPS != nil, "udp": s.config, "links": links, "listening": s.conn != nil})
	})
	settingsMux.HandleFunc("POST /api/settings", func(w http.ResponseWriter, r *http.Request) {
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
			http.Error(w, "Listening, but could not save settings", 500)
		}
	})
	mux.Handle("/api/settings", localSettings(settingsMux))
	mux.HandleFunc("POST /api/game-target", s.placeGameTarget)
	mux.HandleFunc("POST /api/target", func(w http.ResponseWriter, r *http.Request) {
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
	})
	up := websocket.Upgrader{}
	mux.HandleFunc("GET /api/live", func(w http.ResponseWriter, r *http.Request) {
		ws, err := up.Upgrade(w, r, nil)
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
	})
	http.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.Method == "POST" && r.Header.Get("Content-Type") != "application/json" {
			http.Error(w, "Expected JSON", http.StatusUnsupportedMediaType)
			return
		}
		limit := int64(1024)
		if r.URL.Path == "/api/market-profiles" {
			limit = 65536
		}
		r.Body = http.MaxBytesReader(w, r.Body, limit)
		mux.ServeHTTP(w, r)
	})
	http.Handle("/", mux)
	fmt.Println("MotorTown Companion — LAN navigation")
	for _, link := range links {
		fmt.Println(link)
	}
	srv := http.Server{Handler: http.NewCrossOriginProtection().Handler(http.DefaultServeMux), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, IdleTimeout: 60 * time.Second}
	if phoneMain != nil {
		go func() {
			if err := srv.Serve(listener); err != nil && err != http.ErrServerClosed {
				log.Print(err)
			}
		}()
		phoneMain(fmt.Sprintf("http://127.0.0.1:%d", host.Port), s.driving)
		srv.Close()
		return
	}
	if launch {
		cmd := []string{"xdg-open"}
		switch runtime.GOOS {
		case "windows":
			cmd = []string{"rundll32", "url.dll,FileProtocolHandler"}
		case "darwin":
			cmd = []string{"open"}
		}
		if err := exec.Command(cmd[0], append(cmd[1:], links[0])...).Start(); err != nil {
			log.Print(err)
		}
	}
	log.Fatal(srv.Serve(listener))
}

func localSettings(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, _ := net.SplitHostPort(r.RemoteAddr)
		if !net.ParseIP(host).IsLoopback() || (settingsToken != "" && r.Header.Get("X-Launcher") != settingsToken) {
			http.Error(w, "Open Settings in the Windows launcher.", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}
