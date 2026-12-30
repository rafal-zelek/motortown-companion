package release

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type roundtrip func(*http.Request) (*http.Response, error)

func (fn roundtrip) RoundTrip(r *http.Request) (*http.Response, error) { return fn(r) }

func TestSignedUpdate(t *testing.T) {
	pub, key, _ := ed25519.GenerateKey(rand.Reader)
	root, offline, _ := ed25519.GenerateKey(rand.Reader)
	cache := filepath.Join(t.TempDir(), "policy")
	data := "MZ sample"
	manifest := fmt.Sprintf("%x  %s\n", sha256.Sum256([]byte(data)), exe)
	files := map[string]string{}
	prefix := base + "v1.10.0/"
	files[prefix+"RELEASE_NOTES.md"] = "notes"
	newestTag := "v1.10.0"
	files[prefix+"SHA256SUMS"] = manifest
	files[prefix+"update.sig"] = string(ed25519.Sign(key, []byte("v1.10.0\n"+manifest)))
	files[prefix+exe] = data
	publish := func(rev int, active ed25519.PublicKey, blocked string, expiry time.Time) {
		keys := ""
		if active != nil {
			keys = fmt.Sprintf(`{"kid":"test","kty":"OKP","crv":"Ed25519","use":"sig","x":"%s"}`, base64.RawURLEncoding.EncodeToString(active))
		}
		raw := fmt.Sprintf(`{"revision":%d,"expires":"%s","keys":[%s],"revoked_sha256":[%s]}`, rev, expiry.UTC().Format(time.RFC3339), keys, blocked)
		files[policyURL+"json"] = raw
		files[policyURL+"sig"] = base64.StdEncoding.EncodeToString(ed25519.Sign(offline, []byte(raw)))
	}
	until := time.Now().Add(time.Hour)
	publish(1, pub, "", until)
	var during func()
	old := client.Transport
	defer func() { client.Transport = old }()
	downloads := 0
	client.Transport = roundtrip(func(r *http.Request) (*http.Response, error) {
		if during != nil && r.URL.String() == prefix+exe {
			during()
		}
		if name, ok := strings.CutPrefix(r.URL.String(), latest); ok && newestTag != "" {
			return &http.Response{StatusCode: 302, Body: http.NoBody, Header: http.Header{"Location": {base + newestTag + "/" + name}}}, nil
		}
		v, ok := files[r.URL.String()]
		status := 200
		if !ok {
			status = 404
		}
		if r.URL.Host == "api.github.com" {
			t.Error("asked the GitHub API")
		}
		if strings.HasSuffix(r.URL.Path, "/"+exe) {
			downloads++
		}
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(v)), Header: make(http.Header)}, nil
	})
	v := Check("v1.9.9")
	if v.Version != "v1.10.0" || v.Notes != "notes" || downloads != 0 {
		t.Fatal(v, downloads)
	}
	for _, version := range []string{"v1.9.9", "v1.9.0", "v1.10.0-rc.1", "../other"} {
		if _, err := download("v1.9.9", version, root, cache); err == nil {
			t.Fatal(version)
		}
	}
	if downloads != 0 {
		t.Fatal("unexpected download")
	}
	b, e := download("v1.9.9", v.Version, root, cache)
	if e != nil || string(b) != data {
		t.Fatal(e)
	}
	files[prefix+exe] = "MZ modified"
	if _, e = download("v1.9.9", v.Version, root, cache); e == nil {
		t.Fatal("tampered EXE")
	}
	files[prefix+exe] = data
	files[prefix+"update.sig"] = string(ed25519.Sign(key, []byte("v1.9.9\n"+manifest)))
	if _, e = download("v1.9.9", v.Version, root, cache); e == nil {
		t.Fatal("wrong version signature")
	}
	files[prefix+"update.sig"] = string(ed25519.Sign(key, []byte(v.Version+"\n"+manifest)))
	check := func(want error) {
		t.Helper()
		b, err := download("v1.9.9", v.Version, root, cache)
		if !errors.Is(err, want) || (want != nil && b != nil) {
			t.Fatalf("got %v, want %v", err, want)
		}
	}
	files[policyURL+"sig"] = "broken"
	check(ErrPolicy)
	publish(2, pub, "", time.Now().Add(-time.Hour))
	check(ErrPolicy)
	publish(2, pub, "", until)
	during = func() { publish(3, pub, fmt.Sprintf("%q", manifest[:64]), until) }
	check(ErrRevoked)
	during = nil
	check(ErrRevoked)
	publish(2, pub, "", until)
	check(ErrPolicy)
	publish(3, pub, "", until)
	check(ErrPolicy)
	publish(4, nil, "", until)
	check(ErrRevoked)
	next, key2, _ := ed25519.GenerateKey(rand.Reader)
	publish(5, next, "", until)
	check(ErrRevoked)
	files[prefix+"update.sig"] = string(ed25519.Sign(key2, []byte(v.Version+"\n"+manifest)))
	check(nil)
	found := func(want string) {
		t.Helper()
		if v := Check("v1.0.0"); v.Version != "" || !strings.Contains(v.Message, want) {
			t.Fatalf("got %+v, want %q", v, want)
		}
	}
	delete(files, prefix+"update.sig")
	found("missing signed update")
	// Release lines of the mods and candidates are not application releases.
	for _, other := range []string{"v0.2.0", "v2.0.0-rc.1", ""} {
		newestTag = other
		found("No stable release")
	}
	newestTag = "v1.0.0"
	found("Up to date")
}

func TestLatestRedirect(t *testing.T) {
	old := client.Transport
	defer func() { client.Transport = old }()
	for location, asked := range map[string]bool{
		"https://release-assets.githubusercontent.com/x": true,
		"https://evil.example/v9.0.0/update.sig":         false,
		"http://github.com/x":                            false,
		"https://github.com.evil.example/x":              false,
		"https://raw.githubusercontent.com/x":            false,
		"https://api.github.com/x":                       false,
	} {
		followed := false
		client.Transport = roundtrip(func(r *http.Request) (*http.Response, error) {
			if strings.HasPrefix(r.URL.String(), latest) {
				return &http.Response{StatusCode: 302, Body: http.NoBody, Header: http.Header{"Location": {location}}}, nil
			}
			followed = true
			return &http.Response{StatusCode: 404, Body: http.NoBody, Header: http.Header{}}, nil
		})
		if v := Check("v1.0.0"); v.Version != "" || followed != asked {
			t.Errorf("%s: %+v, followed %t", location, v, followed)
		}
	}
}
func TestRollback(t *testing.T) {
	p := filepath.Join(t.TempDir(), exe)
	if err := os.WriteFile(p, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	err := Replace(p, []byte("new"), func(string) error { return errors.New("failed") })
	b, _ := os.ReadFile(p)
	if err == nil || string(b) != "original" {
		t.Fatal("restore", err)
	}
	err = Replace(p, []byte("new"), func(string) error { return nil })
	b, _ = os.ReadFile(p)
	prev, _ := os.ReadFile(p + ".previous")
	if err != nil || string(b) != "new" || string(prev) != "original" {
		t.Fatal(err)
	}
}

// Validate the exact candidate against the signed policy on the release branch.
func TestReleasePolicy(t *testing.T) {
	read := func(name string) []byte {
		b, err := os.ReadFile("../../" + name)
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	root, _ := base64.StdEncoding.DecodeString(strings.TrimSpace(rootText))
	raw := read("updates/jwks.json")
	proof := read("updates/jwks.sig")
	sig, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(proof)))
	if err != nil || len(root) != 32 || !ed25519.Verify(root, raw, sig) {
		t.Fatal("invalid policy signature")
	}
	version := os.Getenv("CHECK_SIGNED_RELEASE")
	if version == "" {
		return
	}
	p, err := verifyPolicy(root, raw, proof, filepath.Join(t.TempDir(), "policy"))
	if err != nil {
		t.Fatal(err)
	}
	if err = p.allow(version, read("dist/SHA256SUMS"), read("dist/update.sig")); err != nil {
		t.Fatal(err)
	}
}
