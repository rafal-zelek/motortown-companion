package main

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/rafal-zelek/motortown-companion/internal/localweb"
)

func TestMarketProfiles(t *testing.T) {
	file := filepath.Join(t.TempDir(), "config", "market-profiles.json")
	open := func() (*profileStore, *localweb.Control) {
		control, err := localweb.NewControl("private")
		if err != nil {
			t.Fatal(err)
		}
		store := &profileStore{path: file}
		store.register(control)
		return store, control
	}
	store, control := open()
	request := func(method, path, body string, local bool, want int) string {
		t.Helper()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		if local {
			r.Header.Set(localweb.TokenHeader, "private")
		}
		w := httptest.NewRecorder()
		if path == "/api/market-profile" {
			store.active(w, r)
		} else {
			control.ServeHTTP(w, r)
		}
		if w.Code != want {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body.String())
		}
		return w.Body.String()
	}
	active := func(name, url string) {
		t.Helper()
		var p map[string]string
		err := json.Unmarshal([]byte(request("GET", "/api/market-profile", "", false, 200)), &p)
		if err != nil || len(p) != 2 || p["serverId"] != name || p["marketUrl"] != url {
			t.Fatalf("active profile: %v %v", p, err)
		}
	}
	active("", "")
	const path = "/api/market-profiles"
	profiles := `{"selected":"A","servers":{"A":"https://example.test/a","B":"http://192.0.2.2:3000/api/market/"}}`
	request("GET", path, "", false, 403)
	request("POST", path, profiles, false, 403)
	request("POST", path, profiles, true, 200)
	active("A", "https://example.test/a/")
	store, control = open()
	active("A", "https://example.test/a/")
	request("POST", path, strings.Replace(profiles, `"selected":"A"`, `"selected":"B"`, 1), true, 200)
	active("B", "http://192.0.2.2:3000/api/market/")
	for _, url := range []string{"file:///etc", "https://k@example.test", "https://example.test/?key=k", "https://example.test/#q", "//example.test/api", ""} {
		request("POST", path, strings.Replace(profiles, "https://example.test/a", url, 1), true, 400)
	}
	request("POST", path, `{"selected":"missing","servers":{}}`, true, 400)
	request("POST", path, profiles+"{}", true, 400)
	active("B", "http://192.0.2.2:3000/api/market/")
	request("POST", path, strings.Replace(profiles, `"selected":"A"`, `"selected":""`, 1), true, 200)
	active("", "")
	if got := request("GET", path, "", true, 200); !strings.Contains(got, "https://example.test/a/") {
		t.Fatal("Saved profiles lost when using offline map")
	}
	if err := os.WriteFile(file, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	request("GET", "/api/market-profile", "", false, 500)
}
