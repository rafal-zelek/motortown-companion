package mods

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"testing"
)

// github answers for GitHub's hosts, and fails the test for any other.
type github struct {
	t     *testing.T
	mu    sync.Mutex
	files map[string][]byte
	down  bool
	asked []string
}

func (g *github) RoundTrip(r *http.Request) (*http.Response, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if host := r.URL.Host; host != "github.com" && host != "raw.githubusercontent.com" {
		g.t.Errorf("contacted %s", r.URL)
	}
	if g.down {
		return nil, fmt.Errorf("no route to host")
	}
	g.asked = append(g.asked, r.URL.String())
	data, ok := g.files[r.URL.String()]
	status := http.StatusOK
	if !ok {
		status = http.StatusNotFound
	}
	header := http.Header{}
	if ok {
		header.Set("ETag", fmt.Sprintf(`"%x"`, sha256.Sum256(data)))
	}
	return &http.Response{StatusCode: status, Header: header, Request: r, ContentLength: int64(len(data)), Body: io.NopCloser(bytes.NewReader(data))}, nil
}

func (g *github) with(change func()) {
	g.mu.Lock()
	defer g.mu.Unlock()
	change()
}

// TestRealFederation runs the real client up to the attestation check. A
// successful install needs a signature that only GitHub, or a test helper inside
// Federation's own module, can make.
func TestRealFederation(t *testing.T) {
	raw := "https://raw.githubusercontent.com/" + author + "/HEAD/"
	release := "https://github.com/" + author + "/releases/download/v1.2.0/mtmod-federation.zip"
	catalog, _ := json.Marshal(object{"catalog": 1, "name": "Author's mods", "homepage": "https://github.com/author/mods", "mods": []object{{
		"id": lights, "target": "client", "name": "Lights", "summary": "Better lights", "icon": "icon.png", "changelog": "CHANGELOG.md",
		"release": object{"version": "1.2.0", "tag": "v1.2.0", "asset": "mtmod-federation.zip"},
	}}})
	hub := &github{t: t, files: map[string][]byte{
		raw + "mtmod-catalog.json": catalog,
		raw + "icon.png":           picture(t, "png", 256, 256, false),
		raw + "CHANGELOG.md":       []byte("# Changelog\n\n## 1.2.0 - 2026-11-01\n\n- Brighter\n"),
	}}
	e := setup(t)
	if err := os.WriteFile(filepath.Join(e.root, "MotorTown", "Binaries", "Win64", "MotorTown-Win64-Shipping.exe"), []byte("game"), 0o644); err != nil {
		t.Fatal(err)
	}
	options := e.service.Options
	options.Dir, options.Transport = filepath.Join(t.TempDir(), "mods"), hub
	real, err := New(options)
	if err != nil {
		t.Fatal(err)
	}
	e.use(real)

	if got := ask[apiError](e, 422, "POST", "/api/mods/repos", object{"url": "github.com/no/body"}); got.Code != "notFound" {
		t.Fatal(got)
	}
	e.add()
	mod := e.mod(lights)
	if mod.State != notInstalled || mod.Cover != nil {
		t.Fatalf("%+v", mod)
	}
	if w := e.request("GET", *mod.Icon, ""); w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	if details := ask[modDetails](e, 200, "GET", "/api/mods/items/"+lights, nil); !slices.Equal(details.Versions[0].Notes, []string{"Brighter"}) {
		t.Fatalf("%+v", details.Versions)
	}

	hub.with(func() { hub.down = true })
	if got := ask[apiError](e, 422, "POST", "/api/mods/repos", object{"url": "github.com/no/body"}); got.Code != "offline" {
		t.Fatal(got)
	}
	if view := ask[overview](e, 200, "POST", "/api/mods/check", object{"force": true}); !view.Offline || len(view.Repositories[1].Mods) != 1 {
		t.Fatalf("%+v", view)
	}
	op := e.finish(e.start(actionInstall, lights), opBlocked)
	if op.Blocker.Kind != "offline" {
		t.Fatalf("%+v", op.Blocker)
	}
	hub.with(func() { hub.down = false })
	e.answer(op, "continue", "")
	if op = e.finish(op, opBlocked); op.Blocker.Kind != "downloadFailed" {
		t.Fatalf("%+v", op.Blocker)
	}
	var unsigned bytes.Buffer
	archive := zip.NewWriter(&unsigned)
	file, _ := archive.Create("release.json")
	io.WriteString(file, "{}")
	archive.Close()
	hub.with(func() { hub.files[release] = unsigned.Bytes() })
	e.answer(op, "continue", "")
	if op = e.finish(op, opBlocked); op.Blocker.Kind != "attestationMissing" {
		t.Fatalf("%+v", op.Blocker)
	}
	e.refused(op, "accept", fmt.Sprintf("%x", sha256.Sum256(unsigned.Bytes())))
	if e.mod(lights).State != blockedMod {
		t.Fatal("not blocked")
	}
	if _, err := os.Stat(filepath.Join(e.root, "mtmod")); !os.IsNotExist(err) {
		t.Fatal("the game folder changed:", err)
	}
	ask[apiError](e, 404, "POST", "/api/mods/operations", object{"action": "remove", "modIds": []string{lights}})
}
