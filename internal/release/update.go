package release

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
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

const releases = "https://github.com/rafal-zelek/motortown-companion/releases/"

// latest redirects to the same file of the release that GitHub marks as latest.
const latest = releases + "latest/download/"
const base = releases + "download/"
const exe = "MotorTownCompanion.exe"

var client = &http.Client{Timeout: 90 * time.Second, CheckRedirect: func(r *http.Request, via []*http.Request) error {
	h := r.URL.Hostname()
	if len(via) > 4 || r.URL.Scheme != "https" || (h != "github.com" && h != "release-assets.githubusercontent.com" && h != "objects.githubusercontent.com") {
		return errors.New("unexpected release redirect")
	}
	return nil
}}

// tag leaves out v0.Y.Z, which are releases of the mods.
var tag = regexp.MustCompile(`^v([1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$`)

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

// Check looks up the newest release without the GitHub API, which limits how
// often an address may ask. Its signature is checked only by Download.
func Check(current string) Info {
	out := Info{Current: current, Message: "Can't reach GitHub. Try again later."}
	version, signed, err := newest()
	switch {
	case err != nil:
	case version == "":
		out.Message = "No stable release found."
	case !newer(version, current):
		out.Message = "Up to date"
	case !signed:
		out.Message = "Release missing signed update."
	default:
		out.Version = version
		out.Message = version + " available"
		if notes, err := fetch(base+version+"/RELEASE_NOTES.md", 256<<10); err == nil {
			out.Notes = string(notes)
		}
	}
	return out
}

// newest follows the redirect of latest to learn the version. It is empty if
// there is no release of the application.
func newest() (version string, signed bool, err error) {
	c := *client
	c.Timeout = 12 * time.Second
	c.CheckRedirect = func(r *http.Request, via []*http.Request) error {
		if err := client.CheckRedirect(r, via); err != nil {
			return err
		}
		if rest, ok := strings.CutPrefix(r.URL.String(), base); ok {
			if name, ok := strings.CutSuffix(rest, "/update.sig"); ok && tag.MatchString(name) {
				version = name
			}
		}
		return nil
	}
	r, err := c.Get(latest + "update.sig")
	if err != nil {
		return "", false, err
	}
	r.Body.Close()
	if r.StatusCode != http.StatusOK && r.StatusCode != http.StatusNotFound {
		return "", false, fmt.Errorf("latest release: HTTP %d", r.StatusCode)
	}
	return version, r.StatusCode == http.StatusOK, nil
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
