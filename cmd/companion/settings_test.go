package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestLauncherSettings(t *testing.T) {
	old := settingsToken
	defer func() { settingsToken = old }()
	settingsToken = "private"
	handler := localSettings(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(204) }))
	for _, method := range []string{"GET", "POST"} {
		for _, c := range []struct {
			addr, token string
			want        int
		}{
			{"127.0.0.1:42", "", 403}, {"127.0.0.1:42", "wrong", 403}, {"192.168.1.1:42", "private", 403}, {"127.0.0.1:42", "private", 204},
		} {
			r := httptest.NewRequest(method, "/api/settings", nil)
			r.RemoteAddr = c.addr
			r.Header.Set("X-Launcher", c.token)
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, r)
			if w.Code != c.want {
				t.Fatal(method, c.addr, w.Code)
			}
		}
	}
}
