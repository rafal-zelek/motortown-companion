package main

import (
	"errors"
	"github.com/rafal-zelek/motortown-companion/internal/routing"
	"github.com/rafal-zelek/motortown-companion/internal/telemetry"
	"net"
	"sync"
	"time"
)

type Settings struct {
	GameGPS bool   `json:"gameGPS"`
	Bind    string `json:"bind"`
	Port    int    `json:"port"`
	Source  string `json:"source"`
}
type State struct {
	GameWritable bool   `json:"gameWritable"`
	GameGPS      bool   `json:"gameGPS,omitempty"`
	GameRoute    bool   `json:"gameRoute,omitempty"`
	RouteSource  string `json:"routeSource,omitempty"`
	RouteSlot    int    `json:"routeSlot"`
	*telemetry.Fix
	*routing.Route
	Target      *routing.Point `json:"target"`
	Sender      string         `json:"sender"`
	Arrived     bool           `json:"arrived,omitempty"`
	Unreachable bool           `json:"unreachable"`
	Revision    int            `json:"revision"`
}
type Server struct {
	sync.Mutex
	graph        routing.Graph
	config       Settings
	conn         *net.UDPConn
	state        State
	last         time.Time
	arrivedUntil time.Time
	ignored      map[int]routing.Point
	matched      time.Time
	placement    sync.Mutex
	waypoint     string // authorizes in-game waypoints
}

// A route belongs to exactly one routing mode. Invalidate in-flight
// plans and cached geometry before switching sources.
func (s *Server) setGameGPS(enabled bool) {
	if enabled == s.state.GameGPS {
		return
	}
	s.state.GameGPS = enabled
	s.state.GameWritable = false
	s.state.GameRoute = false
	s.state.RouteSource = ""
	s.state.RouteSlot = 0
	s.state.Target = nil
	s.state.Route = nil
	s.state.Unreachable = false
	s.state.Arrived = false
	s.ignored = nil
	s.matched = time.Time{}
	s.state.Revision++
}

func (s *Server) listen(c Settings) error {
	s.Lock()
	defer s.Unlock()
	ip := net.ParseIP(c.Bind).To4()
	if ip == nil || c.Port < 1024 || c.Port > 65535 || c.Source != "" && net.ParseIP(c.Source).To4() == nil {
		return errors.New("Check the IPv4 address and UDP port")
	}
	if s.conn != nil && c.Bind == s.config.Bind && c.Port == s.config.Port && c.Source == s.config.Source {

		s.config = c
		return nil
	}
	if s.conn == nil || c.Bind != s.config.Bind || c.Port != s.config.Port {
		var old *net.UDPAddr
		if s.conn != nil && c.Port == s.config.Port {
			old = s.conn.LocalAddr().(*net.UDPAddr)
			s.conn.Close()
			s.conn = nil
		}
		conn, err := net.ListenUDP("udp4", &net.UDPAddr{IP: ip, Port: c.Port})
		if err != nil {
			if old != nil {
				s.conn, _ = net.ListenUDP("udp4", old)
				if s.conn != nil {
					go s.receive(s.conn)
				}
			}
			return err
		}
		if s.conn != nil {
			s.conn.Close()
		}
		s.conn = conn
		go s.receive(conn)
	}
	s.clearGame()
	s.ignored = nil

	s.config = c
	s.state.GameWritable = false
	s.state.Fix = nil
	s.state.Arrived = false
	s.state.Unreachable = false
	s.state.Route = nil
	s.state.Revision++
	s.state.Sender = ""
	s.last = time.Time{}
	return nil
}
func (s *Server) receive(conn *net.UDPConn) {
	b := make([]byte, 65536)
	for {
		n, addr, err := conn.ReadFromUDP(b)
		if err != nil {
			return
		}
		f, ok := telemetry.Decode(b[:n])
		if !ok {
			continue
		}
		ip := addr.IP.String()
		s.Lock()
		if conn == s.conn && (s.config.Source == "" || s.config.Source == ip) && (s.state.Sender == ip || time.Since(s.last) > 3*time.Second) {
			s.state.Fix = &f
			s.last = time.Now()
			s.state.Sender = ip
		}
		s.Unlock()
	}
}

var localNavigationReady func() bool

func (s *Server) run() {
	ticker := time.NewTicker(400 * time.Millisecond)
	defer ticker.Stop()
	var prev routing.Point
	var dest *routing.Point

	var nextGameCheck time.Time
	for range ticker.C {
		if localNavigationReady != nil && time.Now().After(nextGameCheck) {
			active := localNavigationReady()
			s.Lock()
			s.setGameGPS(active)
			s.Unlock()
			nextGameCheck = time.Now().Add(2 * time.Second)
		}
		s.Lock()
		if s.state.Arrived && !time.Now().Before(s.arrivedUntil) {
			s.state.Arrived = false
		}
		a := s.state
		if time.Since(s.last) > 3*time.Second && a.Fix != nil {
			s.clearGame()
			s.state.GameWritable = false
			s.state.Fix = nil
			s.state.Unreachable = false
			s.state.Route = nil
			s.state.Revision++
			s.state.Sender = ""
			dest = nil
			s.Unlock()
			continue
		}
		s.Unlock()
		if a.GameGPS {
			s.syncGame()
			continue
		}
		if a.Fix == nil || a.Target == nil || a.Route != nil && a.Target == dest && routing.Distance(prev, a.Position) < 350 {
			continue
		}
		dest = a.Target
		prev = a.Position
		route := s.graph.Plan(prev, *dest, a.Yaw())
		s.Lock()
		s.applyRoute(dest, route)
		s.Unlock()
	}
}

// Native telemetry stops on foot without a session-end packet.
// Hide the passive overlay before the longer routing timeout expires.
func (s *Server) driving(now time.Time) bool {
	s.Lock()
	defer s.Unlock()
	return s.state.Fix != nil && now.Sub(s.last) < time.Second
}

// Caller holds the lock. A new target can arrive while Plan is running.
func (s *Server) applyRoute(dest *routing.Point, route *routing.Route) {
	if dest != s.state.Target || s.state.Fix == nil {
		return
	}
	s.state.Unreachable = route == nil
	s.state.Arrived = route != nil && route.Meters < 25
	if s.state.Arrived {
		s.state.Target = nil
		route = nil
		s.arrivedUntil = time.Now().Add(2 * time.Second)
	}
	s.state.Route = route
	s.state.Revision++
}
