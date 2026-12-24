package main

import (
	"os"
	"path/filepath"
	"strconv"
	"time"
)

// A short lease limits the local Slate setting to the interactive phone.
// No wheel mappings, game commands or controller IDs cross this boundary.
type padFocus struct {
	dir  string
	next time.Time
}

func (p *padFocus) update(on bool, now time.Time) {
	if !on {
		if p.dir != "" {
			os.Remove(filepath.Join(p.dir, "pad.focus"))
		}
		*p = padFocus{}
		return
	}
	if now.Before(p.next) || discoverGPS == nil {
		return
	}
	p.next = now.Add(500 * time.Millisecond)
	if p.dir == "" {
		var found string
		for _, dir := range discoverGPS() {
			if len(fresh(filepath.Join(dir, "gamepad.live"), 4*time.Second, 128)) == 0 {
				continue
			}
			if found != "" {
				return
			}
			found = dir
		}
		if found == "" {
			return
		}
		p.dir = found
	}
	f, err := os.CreateTemp(p.dir, "pad-*.tmp")
	if err != nil {
		return
	}
	defer os.Remove(f.Name())
	_, err = f.WriteString(strconv.FormatInt(now.Unix(), 10))
	if f.Close() == nil && err == nil {
		os.Rename(f.Name(), filepath.Join(p.dir, "pad.focus"))
	}
}
