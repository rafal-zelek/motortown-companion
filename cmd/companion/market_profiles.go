package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/rafal-zelek/motortown-companion/internal/localweb"
)

// Profiles are operator labels. The sender of a GPS packet is the local
// telemetry source and cannot identify the active multiplayer server.
type marketProfiles struct {
	Selected string            `json:"selected"`
	Servers  map[string]string `json:"servers"`
}

func (p marketProfiles) validate() error {
	if p.Selected != "" && p.Servers[p.Selected] == "" {
		return errors.New("Select a saved server")
	}
	if len(p.Servers) > 32 {
		return errors.New("Save up to 32 servers")
	}
	for id, address := range p.Servers {
		if id == "" || strings.TrimSpace(id) != id || len(id) > 128 || strings.ContainsAny(id, "\r\n\t") {
			return errors.New("Enter a server name of 1–128 bytes")
		}
		u, err := url.Parse(address)
		if err != nil || len(address) > 1024 || (u.Scheme != "https" && u.Scheme != "http") || u.Hostname() == "" || u.User != nil || strings.ContainsAny(address, "\\?# \t\r\n") {
			return errors.New("Enter an absolute HTTP(S) Market API prefix without credentials, query or fragment")
		}
		p.Servers[id] = strings.TrimRight(address, "/") + "/"
	}
	return nil
}

func readMarketProfiles(path string) (marketProfiles, error) {
	p := marketProfiles{Servers: map[string]string{}}
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return p, nil
	}
	if err != nil {
		return p, err
	}
	if err = json.Unmarshal(data, &p); err != nil {
		return p, err
	}
	return p, p.validate()
}

func saveMarketProfiles(path string, p marketProfiles) error {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".market-profiles-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	err = json.NewEncoder(tmp).Encode(p)
	closeErr := tmp.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(tmp.Name(), path)
}

type profileStore struct {
	mu   sync.Mutex
	path string
}

func writeProfile(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(v)
}

func (s *profileStore) read(w http.ResponseWriter) (marketProfiles, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p, err := readMarketProfiles(s.path)
	if err != nil {
		http.Error(w, "Could not read Market profiles", 500)
	}
	return p, err == nil
}

// active tells every client which Market to read.
func (s *profileStore) active(w http.ResponseWriter, _ *http.Request) {
	if p, ok := s.read(w); ok {
		writeProfile(w, map[string]string{"serverId": p.Selected, "marketUrl": p.Servers[p.Selected]})
	}
}

// register adds profile management to the launcher API.
func (s *profileStore) register(control *localweb.Control) {
	control.HandleFunc("GET /api/market-profiles", func(w http.ResponseWriter, _ *http.Request) {
		if p, ok := s.read(w); ok {
			writeProfile(w, p)
		}
	})
	control.HandleBody("POST /api/market-profiles", 65536, func(w http.ResponseWriter, r *http.Request) {
		var p marketProfiles
		decoder := json.NewDecoder(r.Body)
		decoder.DisallowUnknownFields()
		if decoder.Decode(&p) != nil || p.Servers == nil || decoder.Decode(new(any)) != io.EOF {
			http.Error(w, "Invalid Market profiles", 400)
			return
		}
		if err := p.validate(); err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		if err := saveMarketProfiles(s.path, p); err != nil {
			http.Error(w, "Could not save Market profiles", 500)
			return
		}
		writeProfile(w, p)
	})
}
