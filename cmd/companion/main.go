package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"github.com/rafal-zelek/motortown-companion/internal/localweb"
	"github.com/rafal-zelek/motortown-companion/internal/routing"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
)

// Set by the Windows build.
var setupIntegration func(control *localweb.Control, dir string)
var phoneMain func(url, token string, driving func(time.Time) bool)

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
	token := localweb.NewToken()
	control, err := localweb.NewControl(token)
	if err != nil {
		log.Fatal(err)
	}
	profiles := &profileStore{path: filepath.Join(filepath.Dir(file), "market-profiles.json")}
	s.registerSettings(control, file, links)
	profiles.register(control)
	if setupIntegration != nil {
		setupIntegration(control, filepath.Dir(file))
	}
	public := s.mapHandler(profiles)
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/settings", "/api/market-profiles", "/api/integration":
			host, _, _ := net.SplitHostPort(r.RemoteAddr)
			if !net.ParseIP(host).IsLoopback() {
				http.Error(w, "Open Settings in the Windows launcher.", http.StatusForbidden)
				return
			}
			control.ServeHTTP(w, r)
		default:
			public.ServeHTTP(w, r)
		}
	})
	fmt.Println("MotorTown Companion — LAN navigation")
	for _, link := range links {
		fmt.Println(link)
	}
	if phoneMain == nil {
		fmt.Printf("Settings: %s?launcher#%s\n", links[0], token)
	}
	srv := http.Server{Handler: http.NewCrossOriginProtection().Handler(handler), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, IdleTimeout: 60 * time.Second}
	if phoneMain != nil {
		go func() {
			if err := srv.Serve(listener); err != nil && err != http.ErrServerClosed {
				log.Print(err)
			}
		}()
		phoneMain(fmt.Sprintf("http://127.0.0.1:%d", host.Port), token, s.driving)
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
