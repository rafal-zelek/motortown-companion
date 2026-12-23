package main

import (
	"crypto/rand"
	"encoding/json"
	"flag"
	"fmt"
	"github.com/gorilla/websocket"
	companion "github.com/rafal-zelek/motortown-companion"
	"github.com/rafal-zelek/motortown-companion/internal/routing"
	"github.com/skip2/go-qrcode"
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
	flag.StringVar(&c.Bind, "bind", c.Bind, "Local UDP IPv4 address")
	flag.IntVar(&c.Port, "port", c.Port, "UDP port")
	flag.StringVar(&c.Source, "source", c.Source, "Game IPv4 filter")
	web := flag.String("http", "0.0.0.0:33331", "HTTP address")
	launch := flag.Bool("open", true, "Open the default browser")
	flag.Parse()
	listener, err := net.Listen("tcp4", *web)
	if err != nil {
		log.Fatal(err)
	}
	host := listener.Addr().(*net.TCPAddr)
	var links []string
	addrs, _ := net.InterfaceAddrs()
	token := rand.Text()
	for _, a := range addrs {
		v, ok := a.(*net.IPNet)
		if !ok || v.IP.To4() == nil || !v.IP.IsPrivate() && !v.IP.IsLoopback() {
			continue
		}
		if !host.IP.IsUnspecified() && !host.IP.Equal(v.IP) {
			continue
		}
		link := fmt.Sprintf("http://%s:%d/#%s", v.IP, host.Port, token)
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
	files, _ := fs.Sub(companion.Web, "web")
	mux.Handle("/", http.FileServer(http.FS(files)))
	mux.HandleFunc("GET /api/graph", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Write(routing.Map)
	})
	mux.HandleFunc("GET /api/settings", func(w http.ResponseWriter, r *http.Request) {
		s.Lock()
		defer s.Unlock()
		json.NewEncoder(w).Encode(map[string]any{"udp": s.config, "links": links, "listening": s.conn != nil})
	})
	mux.HandleFunc("GET /api/qr", func(w http.ResponseWriter, r *http.Request) {
		for _, link := range links {
			if r.URL.Query().Get("url") == link {
				png, err := qrcode.Encode(link, qrcode.Medium, 256)
				if err != nil {
					http.Error(w, "QR error", 500)
					return
				}
				w.Header().Set("Content-Type", "image/png")
				w.Write(png)
				return
			}
		}
		http.NotFound(w, r)
	})
	mux.HandleFunc("POST /api/settings", func(w http.ResponseWriter, r *http.Request) {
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
	mux.HandleFunc("POST /api/target", func(w http.ResponseWriter, r *http.Request) {
		var p []float64
		if json.NewDecoder(r.Body).Decode(&p) != nil || p != nil && (len(p) != 2 || p[0] < -1280000 || p[0] > 920000 || p[1] < -320000 || p[1] > 1880000) {
			http.Error(w, "Select a point on Jeju", 400)
			return
		}
		s.Lock()
		defer s.Unlock()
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
		if r.URL.Path == "/api/session" && r.Method == "POST" && r.Header.Get("Authorization") == "Bearer "+token {
			http.SetCookie(w, &http.Cookie{Name: "mtc", Value: token, Path: "/api/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
			return
		}
		cookie, err := r.Cookie("mtc")
		if err != nil || cookie.Value != token || r.Method == "POST" && r.Header.Get("Content-Type") != "application/json" {
			http.Error(w, "Open the link from the console", 401)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 1024)
		mux.ServeHTTP(w, r)
	})
	http.Handle("/", mux)
	fmt.Println("MotorTown Companion — private session links")
	for _, link := range links {
		fmt.Println(link)
	}
	if *launch {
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
	srv := http.Server{ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, IdleTimeout: 60 * time.Second}
	log.Fatal(srv.Serve(listener))
}
