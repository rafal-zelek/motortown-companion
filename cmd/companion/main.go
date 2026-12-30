package main

import (
	"flag"
	"fmt"
	"github.com/rafal-zelek/motortown-companion/internal/localweb"
	"github.com/rafal-zelek/motortown-companion/internal/release"
	"github.com/rafal-zelek/motortown-companion/internal/routing"
	"github.com/rafal-zelek/motortown-mod-federation/modsui"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"time"
)

// Set by the Windows build.
var phoneMain func(windowConfig)

type windowConfig struct {
	dir     string // holds settings.json and shortcuts.json
	control string // serves the launcher window only
	token   string // authorizes the launcher window on control
	local   string // the LAN listener on this computer
	driving func(time.Time) bool
}

func main() {
	file := os.Getenv("COMPANION_CONFIG")
	if file == "" {
		root, err := os.UserConfigDir()
		if err != nil {
			fatal("Could not find the settings folder.", err)
		}
		file = filepath.Join(root, "MotorTownCompanion", "settings.json")
	}
	var closing, portWait time.Duration
	if phoneMain != nil {
		portWait = 3 * time.Second
		if slices.Contains(os.Args[1:], restartedFlag) {
			// The updated copy starts before the old one has closed.
			closing, portWait = 30*time.Second, 15*time.Second
		}
		if !acquireInstance(closing) {
			return
		}
		if err := logToFile(filepath.Dir(file)); err != nil {
			notify("Companion runs without a log file.\n\n" + err.Error())
		}
		log.Print("started")
	}
	c, notice := loadSettings(file, Settings{Bind: "0.0.0.0", Port: 33330})
	if notice != "" {
		notify(notice)
	}
	web := "0.0.0.0:33331"
	private := "127.0.0.1:0"
	launch := false
	token := localweb.NewToken()
	// The mod manager is Federation's; its default look is that of the launcher.
	modOptions := modsui.Options{
		Dir: filepath.Join(filepath.Dir(file), "mods"), Token: token, App: "Companion", HomeURL: "/?launcher",
		Repositories: []modsui.Repository{{Repo: "rafal-zelek/motortown-companion", Name: "MotorTown Companion", ID: release.RepositoryID, Reserved: []string{gpsMod}}},
	}
	if phoneMain == nil {
		var game string
		flag.StringVar(&c.Bind, "bind", c.Bind, "UDP address")
		flag.IntVar(&c.Port, "port", c.Port, "UDP port")
		flag.StringVar(&c.Source, "source", c.Source, "Game IPv4 filter")
		flag.StringVar(&web, "http", web, "HTTP address")
		flag.StringVar(&private, "control", private, "Loopback address of the settings API")
		flag.BoolVar(&launch, "open", true, "Open the default browser")
		flag.StringVar(&game, "game", "", "Game folder for the mods")
		flag.Parse()
		if game != "" {
			gameFolders = func() []string { return []string{game} }
			modOptions.FindGame = func() (string, error) { return modsui.FindGame([]string{game}) }
		}
	}
	listener, err := listenRetry(web, portWait)
	if err != nil {
		fatal("Could not open the map address "+web+". Close the program that uses this port and start Companion again.", err)
	}
	controlListener, err := net.Listen("tcp4", private)
	if err != nil {
		fatal("Could not open a local port for the launcher window.", err)
	}
	if !controlListener.Addr().(*net.TCPAddr).IP.IsLoopback() {
		fatal("The settings API must listen on a loopback address.", nil)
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
		fatal("Select a local or private HTTP address.", nil)
	}
	s := Server{graph: routing.Load()}
	if err := s.listen(c); err != nil {
		s.config = c
		log.Print(err)
	}
	go s.run()
	control, err := localweb.NewControl(token)
	if err != nil {
		fatal("Could not protect the launcher API.", err)
	}
	profiles := &profileStore{path: filepath.Join(filepath.Dir(file), "market-profiles.json")}
	s.registerSettings(control, file, links)
	profiles.register(control)
	var mods http.Handler
	modService, err := modsui.New(modOptions)
	if err != nil {
		notify("The Mods screen does not work.\n\n" + err.Error())
	} else {
		mods = modService.Handler()
		modService.Start()
	}
	srv, controlSrv := s.servers(profiles, control, mods)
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
			dir:     filepath.Dir(file),
			control: controlURL,
			token:   token,
			local:   fmt.Sprintf("http://127.0.0.1:%d/", host.Port),
			driving: s.driving,
		})
		srv.Close()
		controlSrv.Close()
		return
	}
	if launch {
		if err := modsui.OpenURL(links[0]); err != nil {
			log.Print(err)
		}
	}
	log.Fatal(srv.Serve(listener))
}
