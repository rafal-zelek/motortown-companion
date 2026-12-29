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

func registerMarketProfiles(mux *http.ServeMux, path string) {
	var mu sync.Mutex
	write := func(w http.ResponseWriter, v any) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		json.NewEncoder(w).Encode(v)
	}
	mux.HandleFunc("GET /api/market-profile", func(w http.ResponseWriter, _ *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		p, err := readMarketProfiles(path)
		if err != nil {
			http.Error(w, "Could not read Market profiles", 500)
			return
		}
		write(w, map[string]string{"serverId": p.Selected, "marketUrl": p.Servers[p.Selected]})
	})
	private := http.NewServeMux()
	private.HandleFunc("GET /api/market-profiles", func(w http.ResponseWriter, _ *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		p, err := readMarketProfiles(path)
		if err != nil {
			http.Error(w, "Could not read Market profiles", 500)
			return
		}
		write(w, p)
	})
	private.HandleFunc("POST /api/market-profiles", func(w http.ResponseWriter, r *http.Request) {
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
		mu.Lock()
		defer mu.Unlock()
		if err := saveMarketProfiles(path, p); err != nil {
			http.Error(w, "Could not save Market profiles", 500)
			return
		}
		write(w, p)
	})
	mux.Handle("/api/market-profiles", localSettings(private))
}
