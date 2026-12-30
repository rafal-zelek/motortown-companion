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
var phoneMain func(windowConfig)

type windowConfig struct {
	control string // serves the launcher window only
	token   string // authorizes the launcher window on control
	local   string // the LAN listener on this computer
	grant   string // URL fragment that lets the map on this computer set in-game waypoints
	driving func(time.Time) bool
}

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
	private := "127.0.0.1:0"
	launch := false
	if phoneMain == nil {
		flag.StringVar(&c.Bind, "bind", c.Bind, "UDP address")
		flag.IntVar(&c.Port, "port", c.Port, "UDP port")
		flag.StringVar(&c.Source, "source", c.Source, "Game IPv4 filter")
		flag.StringVar(&web, "http", web, "HTTP address")
		flag.StringVar(&private, "control", private, "Loopback address of the settings API")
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
	controlListener, err := net.Listen("tcp4", private)
	if err != nil {
		log.Fatal(err)
	}
	if !controlListener.Addr().(*net.TCPAddr).IP.IsLoopback() {
		log.Fatal("The settings API must listen on a loopback address")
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
	s := Server{graph: routing.Load(), waypoint: localweb.NewToken()}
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
	srv, controlSrv := s.servers(profiles, control)
	go func() {
		if err := controlSrv.Serve(controlListener); err != http.ErrServerClosed {
			log.Print(err)
		}
	}()
	controlURL := fmt.Sprintf("http://%s/", controlListener.Addr())
	fmt.Println("MotorTown Companion — LAN navigation")
	for _, link := range links {
		fmt.Println(link)
	}
	if phoneMain == nil {
		fmt.Printf("Settings: %s?launcher#%s\n", controlURL, token)
	}
	if phoneMain != nil {
		go func() {
			if err := srv.Serve(listener); err != nil && err != http.ErrServerClosed {
				log.Print(err)
			}
		}()
		phoneMain(windowConfig{
			control: controlURL,
			token:   token,
			local:   fmt.Sprintf("http://127.0.0.1:%d/", host.Port),
			grant:   "#waypoint=" + s.waypoint,
			driving: s.driving,
		})
		srv.Close()
		controlSrv.Close()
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
