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
	Bind   string `json:"bind"`
	Port   int    `json:"port"`
	Source string `json:"source"`
}
type State struct {
	*telemetry.Fix
	*routing.Route
	Target      *routing.Point `json:"target"`
	Sender      string         `json:"sender"`
	Unreachable bool           `json:"unreachable"`
	Revision    int            `json:"revision"`
}
type Server struct {
	sync.Mutex
	graph  routing.Graph
	config Settings
	conn   *net.UDPConn
	state  State
	last   time.Time
}

func (s *Server) listen(c Settings) error {
	s.Lock()
	defer s.Unlock()
	ip := net.ParseIP(c.Bind).To4()
	if ip == nil || c.Port < 1024 || c.Port > 65535 || c.Source != "" && net.ParseIP(c.Source).To4() == nil {
		return errors.New("Check the IPv4 address and UDP port")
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
	s.config = c
	s.state.Fix = nil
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
func (s *Server) run() {
	ticker := time.NewTicker(400 * time.Millisecond)
	defer ticker.Stop()
	var prev routing.Point
	var dest *routing.Point
	for range ticker.C {
		s.Lock()
		a := s.state
		if time.Since(s.last) > 3*time.Second && a.Fix != nil {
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
		if a.Fix == nil || a.Target == nil || a.Route != nil && a.Target == dest && routing.Distance(prev, a.Position) < 350 {
			continue
		}
		dest = a.Target
		prev = a.Position
		route := s.graph.Plan(prev, *dest, a.Yaw())
		s.Lock()
		if dest == s.state.Target && s.state.Fix != nil {
			s.state.Unreachable = route == nil
			s.state.Route = route
			s.state.Revision++
		}
		s.Unlock()
	}
}
