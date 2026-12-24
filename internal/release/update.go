package release

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const api = "https://api.github.com/repos/rafal-zelek/motortown-companion/releases/latest"
const base = "https://github.com/rafal-zelek/motortown-companion/releases/download/"
const exe = "MotorTownCompanion.exe"

var client = &http.Client{Timeout: 90 * time.Second, CheckRedirect: func(r *http.Request, via []*http.Request) error {
	h := r.URL.Hostname()
	if len(via) > 4 || r.URL.Scheme != "https" || (h != "github.com" && h != "release-assets.githubusercontent.com" && h != "objects.githubusercontent.com") {
		return errors.New("unexpected release redirect")
	}
	return nil
}}
var tag = regexp.MustCompile(`^v(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$`)

func newer(a, b string) bool {
	x, y := tag.FindStringSubmatch(a), tag.FindStringSubmatch(b)
	if x == nil || y == nil {
		return false
	}
	for i := 1; i < 4; i++ {
		u, _ := strconv.Atoi(x[i])
		v, _ := strconv.Atoi(y[i])
		if u != v {
			return u > v
		}
	}
	return false
}

type Info struct {
	Current string `json:"current"`
	Version string `json:"version,omitempty"`
	Message string `json:"message"`
	Notes   string `json:"notes,omitempty"`
	Busy    bool   `json:"busy"`
}

func Check(current string) Info {
	out := Info{Current: current, Message: "Can't reach GitHub. Try again later."}
	c := *client
	c.Timeout = 12 * time.Second
	r, e := c.Get(api)
	if e != nil {
		return out
	}
	defer r.Body.Close()
	if r.StatusCode == 404 {
		out.Message = "No stable release found."
		return out
	}
	var v struct {
		Tag               string `json:"tag_name"`
		Body              string
		Draft, Prerelease bool
		Assets            []struct{ Name string }
	}
	if r.StatusCode != 200 || json.NewDecoder(io.LimitReader(r.Body, 2<<20)).Decode(&v) != nil || v.Draft || v.Prerelease || !tag.MatchString(v.Tag) {
		return out
	}
	out.Message = "Up to date"
	if !newer(v.Tag, current) {
		return out
	}
	assets := map[string]bool{}
	for _, a := range v.Assets {
		assets[a.Name] = true
	}
	if !assets[exe] || !assets["update.sig"] || !assets["SHA256SUMS"] {
		out.Message = "Release missing signed update."
		return out
	}
	out.Version = v.Tag
	out.Notes = v.Body
	out.Message = v.Tag + " available"
	return out
}

func fetch(url string, limit int64) ([]byte, error) {
	r, e := client.Get(url)
	if e != nil {
		return nil, e
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return nil, fmt.Errorf("download HTTP %d", r.StatusCode)
	}
	b, e := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if int64(len(b)) > limit || len(b) == 0 {
		return nil, errors.New("invalid download size")
	}
	return b, e
}

// The signed manifest binds the version to the exact executable.
func Download(current, version string) ([]byte, error) {
	dir, e := os.UserConfigDir()
	if e != nil {
		return nil, e
	}
	key, _ := base64.StdEncoding.DecodeString(strings.TrimSpace(rootText))
	return download(current, version, key, filepath.Join(dir, "MotorTownCompanion", "policy.version"))
}
func download(current, version string, key ed25519.PublicKey, cache string) ([]byte, error) {
	if !newer(version, current) || len(key) != ed25519.PublicKeySize {
		return nil, errors.New("invalid update")
	}
	url := base + version + "/"
	manifest, err := fetch(url+"SHA256SUMS", 256)
	if err != nil {
		return nil, err
	}
	signature, err := fetch(url+"update.sig", 64)
	if err != nil {
		return nil, err
	}
	if err = authorize(key, cache, version, manifest, signature); err != nil {
		return nil, err
	}
	data, err := fetch(url+exe, 128<<20)
	if err != nil {
		return nil, err
	}
	if string(manifest) != fmt.Sprintf("%x  %s\n", sha256.Sum256(data), exe) || !strings.HasPrefix(string(data[:min(len(data), 2)]), "MZ") {
		return nil, errors.New("invalid executable")
	}
	if err = authorize(key, cache, version, manifest, signature); err != nil {
		return nil, err
	}
	return data, nil
}

// The running Windows image remains mapped when renamed within its directory.
func Replace(path string, b []byte, start func(string) error) error {
	f, e := os.CreateTemp(filepath.Dir(path), ".companion-*.tmp")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	_, e = f.Write(b)
	if e == nil {
		e = f.Sync()
	}
	closed := f.Close()
	if e != nil {
		return e
	}
	if closed != nil {
		return closed
	}
	backup := path + ".previous"
	if e = os.Rename(path, backup); e != nil {
		return e
	}
	if e = os.Rename(f.Name(), path); e != nil {
		return errors.Join(e, os.Rename(backup, path))
	}
	if e = start(path); e != nil {
		return errors.Join(e, os.Rename(backup, path))
	}
	return nil
}
