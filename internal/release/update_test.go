package release

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/rafal-zelek/motortown-mod-federation/client"
)

type roundtrip func(*http.Request) (*http.Response, error)

func (fn roundtrip) RoundTrip(r *http.Request) (*http.Response, error) { return fn(r) }

// claims stands for an attestation. Federation tests the check of real ones;
// here a bundle is accepted if all its claims are what the updater asks for.
type claims struct {
	Origin client.AssetOrigin
	SHA256 string
}

func fakeVerify(_ context.Context, _ string, bundle []byte, sha256 string, from client.AssetOrigin) error {
	var c claims
	if err := json.Unmarshal(bundle, &c); err != nil || c.Origin != from || c.SHA256 != sha256 {
		return &client.Error{Kind: client.KindAttestationInvalid, Err: fmt.Errorf("%+v is not %+v of %s", c, from, sha256)}
	}
	return nil
}

func digest(data string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(data))) }

// fakeReleases serves files, and newest as the release that GitHub marks as latest.
type fakeReleases struct {
	files     map[string]string
	newest    string
	downloads int
}

func serve(t *testing.T) *fakeReleases {
	t.Helper()
	f := &fakeReleases{files: map[string]string{}}
	old := web.Transport
	t.Cleanup(func() { web.Transport = old })
	web.Transport = roundtrip(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != "github.com" {
			t.Errorf("asked %s", r.URL)
		}
		if name, ok := strings.CutPrefix(r.URL.String(), latest); ok && f.newest != "" {
			return &http.Response{StatusCode: 302, Body: http.NoBody, Header: http.Header{"Location": {base + f.newest + "/" + name}}}, nil
		}
		if strings.HasSuffix(r.URL.Path, "/"+exe) {
			f.downloads++
		}
		v, ok := f.files[r.URL.String()]
		if !ok {
			return &http.Response{StatusCode: 404, Body: http.NoBody, Header: http.Header{}}, nil
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(v)), Header: http.Header{}}, nil
	})
	return f
}

func (f *fakeReleases) publish(version, data string, change func(*claims)) {
	c := claims{Origin: client.AssetOrigin{RepositoryID: "1508953090", OwnerID: "39090390", Workflow: ".github/workflows/publish.yml", Ref: "refs/tags/" + version}, SHA256: digest(data)}
	if change != nil {
		change(&c)
	}
	bundle, _ := json.Marshal(c)
	f.files[base+version+"/"+exe] = data
	f.files[base+version+"/"+attestation] = string(bundle)
}

func TestDownload(t *testing.T) {
	f := serve(t)
	const version, data = "v1.10.0", "MZ sample"
	f.publish(version, data, nil)
	if b, err := download("v1.9.9", version, "", fakeVerify); err != nil || string(b) != data {
		t.Fatal(string(b), err)
	}

	// Not a newer stable release: nothing is even downloaded.
	f.downloads = 0
	for _, other := range []string{"v1.9.9", "v1.9.0", "v1.10.0-rc.1", "v0.2.0", "../other", ""} {
		if other != "" && other[0] == 'v' {
			f.publish(other, data, nil)
		}
		if b, err := download("v1.9.9", other, "", fakeVerify); err == nil || b != nil {
			t.Errorf("accepted %q", other)
		}
	}
	if f.downloads != 0 {
		t.Fatal("downloaded a refused version")
	}

	refused := func(name string, kind client.Kind, message string, verify verifier) {
		t.Helper()
		b, err := download("v1.9.9", version, "", verify)
		if client.KindOf(err) != kind || b != nil || !strings.Contains(Problem(err), message) {
			t.Errorf("%s: %q, %v, %q", name, b, err, Problem(err))
		}
	}
	for name, change := range map[string]func(*claims){
		"other repository":         func(c *claims) { c.Origin.RepositoryID = "1" },
		"other owner":              func(c *claims) { c.Origin.OwnerID = "1" },
		"other workflow":           func(c *claims) { c.Origin.Workflow = ".github/workflows/mods.yml" },
		"branch":                   func(c *claims) { c.Origin.Ref = "refs/heads/main" },
		"older EXE as new":         func(c *claims) { c.Origin.Ref = "refs/tags/v1.9.0" },
		"candidate as stable":      func(c *claims) { c.Origin.Ref += "-rc.1" },
		"attestation of other EXE": func(c *claims) { c.SHA256 = digest("MZ other") },
	} {
		f.publish(version, data, change)
		refused(name, client.KindAttestationInvalid, "Could not verify the update: its GitHub attestation is not valid", fakeVerify)
	}
	f.publish(version, data, nil)
	f.files[base+version+"/"+exe] = "MZ tampered"
	refused("tampered EXE", client.KindAttestationInvalid, "Could not verify the update", fakeVerify)

	f.publish(version, data, nil)
	refused("no Sigstore keys", client.KindOffline, "Could not verify the update: Sigstore", func(context.Context, string, []byte, string, client.AssetOrigin) error {
		return &client.Error{Kind: client.KindOffline}
	})
	delete(f.files, base+version+"/"+attestation)
	refused("no attestation", client.KindAttestationMissing, "Could not verify the update: it has no GitHub attestation", fakeVerify)
	f.publish(version, data, nil)
	delete(f.files, base+version+"/"+exe)
	refused("no EXE", client.KindDownloadFailed, "Could not download", fakeVerify)
	f.publish(version, "not a program", nil)
	refused("not a program", client.KindFailed, "Could not verify the update", fakeVerify)
}

func TestCheck(t *testing.T) {
	f := serve(t)
	f.newest = "v1.10.0"
	f.publish(f.newest, "MZ sample", nil)
	f.files[base+"v1.10.0/RELEASE_NOTES.md"] = "notes"
	if v := Check("v1.9.9"); v.Version != "v1.10.0" || v.Notes != "notes" || f.downloads != 0 {
		t.Fatal(v, f.downloads)
	}
	found := func(want string) {
		t.Helper()
		if v := Check("v1.0.0"); v.Version != "" || !strings.Contains(v.Message, want) {
			t.Fatalf("got %+v, want %q", v, want)
		}
	}
	delete(f.files, base+"v1.10.0/"+attestation)
	found("no GitHub attestation")
	// Release lines of the mods and candidates are not application releases.
	for _, other := range []string{"v0.2.0", "v2.0.0-rc.1", ""} {
		f.newest = other
		found("No stable release")
	}
	f.newest = "v1.0.0"
	found("Up to date")
}

func TestLatestRedirect(t *testing.T) {
	old := web.Transport
	defer func() { web.Transport = old }()
	for location, asked := range map[string]bool{
		"https://release-assets.githubusercontent.com/x":                   true,
		"https://evil.example/v9.0.0/MotorTownCompanion.exe.sigstore.json": false,
		"http://github.com/x":                 false,
		"https://github.com.evil.example/x":   false,
		"https://raw.githubusercontent.com/x": false,
		"https://api.github.com/x":            false,
	} {
		followed := false
		web.Transport = roundtrip(func(r *http.Request) (*http.Response, error) {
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
