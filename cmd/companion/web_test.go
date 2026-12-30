package main

import (
	"io"
	"io/fs"
	"net"
	"net/http"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gorilla/websocket"
	companion "github.com/rafal-zelek/motortown-companion"
	"github.com/rafal-zelek/motortown-companion/internal/localweb"
)

const testToken = "launcher-token"
const testGrant = "waypoint-token"

// startServers runs both real listeners and returns their host:port.
func startServers(t *testing.T) (lan, launcher string) {
	t.Helper()
	dir := t.TempDir()
	s := &Server{waypoint: testGrant}
	control, err := localweb.NewControl(testToken)
	if err != nil {
		t.Fatal(err)
	}
	profiles := &profileStore{path: filepath.Join(dir, "market-profiles.json")}
	profiles.register(control)
	s.registerSettings(control, filepath.Join(dir, "settings.json"), nil)
	control.HandleFunc("GET /api/integration", func(http.ResponseWriter, *http.Request) {})
	serve := func(srv *http.Server) string {
		l, err := net.Listen("tcp4", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		go srv.Serve(l)
		t.Cleanup(func() { srv.Close() })
		return l.Addr().String()
	}
	a, b := s.servers(profiles, control)
	return serve(a), serve(b)
}

type call struct {
	method, addr, path, host string
	header                   map[string]string
	body                     string
}

func (c call) do(t *testing.T) (int, http.Header, string) {
	t.Helper()
	r, err := http.NewRequest(c.method, "http://"+c.addr+c.path, strings.NewReader(c.body))
	if err != nil {
		t.Fatal(err)
	}
	r.Host = c.host
	r.Header.Set("Content-Type", "application/json")
	for k, v := range c.header {
		r.Header.Set(k, v)
	}
	res, err := http.DefaultClient.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	body, _ := io.ReadAll(res.Body)
	return res.StatusCode, res.Header, string(body)
}

var controlPaths = []string{"/api/settings", "/api/market-profiles", "/api/integration"}

func TestForeignHostRejected(t *testing.T) {
	lan, launcher := startServers(t)
	auth := map[string]string{localweb.TokenHeader: testToken, "X-Waypoint": testGrant}
	for _, addr := range []string{lan, launcher} {
		_, port, _ := net.SplitHostPort(addr)
		for _, host := range []string{"evil.example", "evil.example:" + port, "127.0.0.1:1", "192.0.2.1:" + port} {
			for _, path := range append([]string{"/", "/jeju.json", "/api/live", "/api/market-profile"}, controlPaths...) {
				if code, _, _ := (call{method: "GET", addr: addr, path: path, host: host, header: auth}).do(t); code != http.StatusMisdirectedRequest {
					t.Errorf("GET %s Host %s: %d", path, host, code)
				}
			}
			for _, path := range []string{"/api/target", "/api/game-target", "/api/settings"} {
				if code, _, _ := (call{method: "POST", addr: addr, path: path, host: host, header: auth, body: "null"}).do(t); code != http.StatusMisdirectedRequest {
					t.Errorf("POST %s Host %s: %d", path, host, code)
				}
			}
		}
		for _, host := range []string{"", "localhost:" + port} {
			if code, _, _ := (call{method: "GET", addr: addr, path: "/", host: host}).do(t); code != 200 {
				t.Errorf("own Host %q: %d", host, code)
			}
		}
	}
}

func TestControlOnlyOnItsListener(t *testing.T) {
	lan, launcher := startServers(t)
	auth := map[string]string{localweb.TokenHeader: testToken}
	for _, path := range controlPaths {
		for _, method := range []string{"GET", "POST"} {
			if code, _, _ := (call{method: method, addr: lan, path: path, header: auth}).do(t); code != 404 {
				t.Errorf("LAN %s %s: %d", method, path, code)
			}
			for _, token := range []string{"", "wrong"} {
				if code, _, _ := (call{method: method, addr: launcher, path: path, header: map[string]string{localweb.TokenHeader: token}}).do(t); code != 403 {
					t.Errorf("control %s %s token %q: %d", method, path, token, code)
				}
			}
		}
		if code, _, _ := (call{method: "GET", addr: launcher, path: path, header: auth}).do(t); code != 200 {
			t.Errorf("control %s: %d", path, code)
		}
	}
	if code, _, _ := (call{method: "POST", addr: launcher, path: "/api/settings", header: map[string]string{localweb.TokenHeader: testToken, "Origin": "http://" + lan, "Sec-Fetch-Site": "same-site"}, body: "{}"}).do(t); code != 403 {
		t.Error("control accepted a page of the LAN listener:", code)
	}
}

func TestLiveSocketOrigin(t *testing.T) {
	lan, launcher := startServers(t)
	for _, addr := range []string{lan, launcher} {
		for _, tc := range []struct {
			host, origin string
			want         int
		}{
			{addr, "http://" + addr, 101},
			{addr, "http://evil.example", 403},
			{addr, "null", 403},
			{"evil.example", "http://evil.example", 421},
		} {
			ws, res, err := websocket.DefaultDialer.Dial("ws://"+addr+"/api/live", http.Header{"Host": {tc.host}, "Origin": {tc.origin}})
			if res == nil {
				t.Fatal(err)
			}
			if res.StatusCode != tc.want {
				t.Errorf("Host %s Origin %s: %d", tc.host, tc.origin, res.StatusCode)
			}
			if ws != nil {
				ws.Close()
			}
		}
	}
}

func TestWaypointNeedsGrant(t *testing.T) {
	lan, launcher := startServers(t)
	for _, tc := range []struct {
		addr, grant string
		want        int
	}{
		{lan, "", 403}, {lan, "wrong", 403}, {lan, testToken, 403},
		{lan, testGrant, 409}, // authorized, but the game is not running
		{launcher, testGrant, 403},
	} {
		code, _, body := (call{method: "POST", addr: tc.addr, path: "/api/game-target", header: map[string]string{"X-Waypoint": tc.grant}, body: "[1,2]"}).do(t)
		if code != tc.want {
			t.Errorf("grant %q: %d %s", tc.grant, code, body)
		}
	}
	if code, _, _ := (call{method: "POST", addr: lan, path: "/api/target", header: map[string]string{"Origin": "http://evil.example"}, body: "null"}).do(t); code != 403 {
		t.Error("foreign page changed the target:", code)
	}
}

func TestPhonePageHasNoSecrets(t *testing.T) {
	lan, launcher := startServers(t)
	paths := []string{"/", "/?phone", "/?launcher", "/jeju.json", "/THIRD_PARTY.txt", "/api/market-profile", "/api/settings", "/api/game-target"}
	web, _ := fs.Sub(companion.Web, "web")
	fs.WalkDir(web, ".", func(path string, d fs.DirEntry, _ error) error {
		if !d.IsDir() {
			paths = append(paths, "/"+path)
		}
		return nil
	})
	for _, path := range paths {
		_, header, body := (call{method: "GET", addr: lan, path: path}).do(t)
		for k, v := range header {
			body += k + strings.Join(v, " ")
		}
		for _, secret := range []string{testToken, testGrant, launcher} {
			if strings.Contains(body, secret) {
				t.Errorf("%s reveals %s", path, secret)
			}
		}
	}
	ws, _, err := websocket.DefaultDialer.Dial("ws://"+lan+"/api/live", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.Close()
	_, frame, err := ws.ReadMessage()
	if err != nil || strings.Contains(string(frame), testToken) || strings.Contains(string(frame), testGrant) || strings.Contains(string(frame), launcher) {
		t.Fatal(string(frame), err)
	}
}

func TestSecurityHeaders(t *testing.T) {
	lan, launcher := startServers(t)
	for _, addr := range []string{lan, launcher} {
		for _, c := range []call{
			{method: "GET", addr: addr, path: "/"},
			{method: "GET", addr: addr, path: "/", host: "evil.example"},
			{method: "GET", addr: addr, path: "/api/settings"},
			{method: "GET", addr: addr, path: "/missing"},
		} {
			_, h, _ := c.do(t)
			csp := h.Get("Content-Security-Policy")
			if !strings.Contains(csp, "default-src 'self'") || !strings.Contains(csp, "frame-ancestors 'none'") || strings.Contains(csp, "unsafe") || h.Get("X-Content-Type-Options") != "nosniff" || h.Get("X-Frame-Options") != "DENY" {
				t.Error(c, h)
			}
			if strings.Contains(csp, "https:") != (addr == lan) {
				t.Error("Market origins belong to the map only:", csp)
			}
		}
	}
}
