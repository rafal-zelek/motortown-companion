package release

import (
	"bytes"
	"context"
	"crypto/sha256"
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

	"github.com/rafal-zelek/motortown-mod-federation/client"
)

const releases = "https://github.com/rafal-zelek/motortown-companion/releases/"

// latest redirects to the same file of the release that GitHub marks as latest.
const latest = releases + "latest/download/"
const base = releases + "download/"
const exe = "MotorTownCompanion.exe"

// attestation is the Sigstore bundle that publish.yml attaches to each release.
const attestation = exe + ".sigstore.json"

var web = &http.Client{Timeout: 90 * time.Second, CheckRedirect: func(r *http.Request, via []*http.Request) error {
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
// often an address may ask. Its attestation is checked only by Download.
func Check(current string) Info {
	out := Info{Current: current, Message: "Can't reach GitHub. Try again later."}
	version, attested, err := newest()
	switch {
	case err != nil:
	case version == "":
		out.Message = "No stable release found."
	case !newer(version, current):
		out.Message = "Up to date"
	case !attested:
		out.Message = version + " cannot be installed: it has no GitHub attestation."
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
func newest() (version string, attested bool, err error) {
	c := *web
	c.Timeout = 12 * time.Second
	c.CheckRedirect = func(r *http.Request, via []*http.Request) error {
		if err := web.CheckRedirect(r, via); err != nil {
			return err
		}
		if rest, ok := strings.CutPrefix(r.URL.String(), base); ok {
			if name, ok := strings.CutSuffix(rest, "/"+attestation); ok && tag.MatchString(name) {
				version = name
			}
		}
		return nil
	}
	r, err := c.Get(latest + attestation)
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
	failed := func(status int, err error) error {
		return &client.Error{Kind: client.KindDownloadFailed, HTTPStatus: status, Err: err}
	}
	r, err := web.Get(url)
	if err != nil {
		return nil, failed(0, err)
	}
	defer r.Body.Close()
	if r.StatusCode != http.StatusOK {
		return nil, failed(r.StatusCode, fmt.Errorf("%s: HTTP %d", url, r.StatusCode))
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if err != nil {
		return nil, failed(0, err)
	}
	if int64(len(b)) > limit || len(b) == 0 {
		return nil, failed(0, fmt.Errorf("%s: invalid size", url))
	}
	return b, nil
}

// Download returns the EXE of a newer stable release, if GitHub attests that
// publish.yml of this repository released exactly these bytes as that version.
func Download(current, version string) ([]byte, error) {
	dir, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	return download(current, version, filepath.Join(dir, "MotorTownCompanion", "sigstore"), client.VerifyAsset)
}

func download(current, version, dir string, verify verifier) ([]byte, error) {
	if !newer(version, current) {
		return nil, fmt.Errorf("%q is not a stable release after %s", version, current)
	}
	url := base + version + "/"
	bundle, err := fetch(url+attestation, 1<<20)
	var failure *client.Error
	if errors.As(err, &failure) && failure.HTTPStatus == http.StatusNotFound {
		return nil, &client.Error{Kind: client.KindAttestationMissing, Err: err}
	}
	if err != nil {
		return nil, err
	}
	data, err := fetch(url+exe, 128<<20)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	if err := verify(ctx, dir, bundle, fmt.Sprintf("%x", sha256.Sum256(data)), originOf(version)); err != nil {
		return nil, err
	}
	if !bytes.HasPrefix(data, []byte("MZ")) {
		return nil, errors.New("the update is not a Windows program")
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
