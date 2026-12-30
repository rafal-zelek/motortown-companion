package localweb

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestControlNeedsToken(t *testing.T) {
	if _, err := NewControl(""); err == nil {
		t.Fatal("control API without a token")
	}
	c, err := NewControl("private")
	if err != nil {
		t.Fatal(err)
	}
	ok := func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(204) }
	c.HandleFunc("GET /api/settings", ok)
	c.HandleFunc("POST /api/settings", ok)
	for _, tc := range []struct {
		method, path, token string
		want                int
	}{
		{"GET", "/api/settings", "", 403},
		{"GET", "/api/settings", "wrong", 403},
		{"POST", "/api/settings", "privat", 403},
		{"GET", "/api/unknown", "", 403},
		{"GET", "/api/settings", "private", 204},
		{"POST", "/api/settings", "private", 204},
		{"DELETE", "/api/settings", "private", 405},
		{"GET", "/api/unknown", "private", 404},
	} {
		r := httptest.NewRequest(tc.method, tc.path, nil)
		r.Header.Set("Content-Type", "application/json")
		if tc.token != "" {
			r.Header.Set(TokenHeader, tc.token)
		}
		w := httptest.NewRecorder()
		c.ServeHTTP(w, r)
		if w.Code != tc.want {
			t.Errorf("%s %s %q: %d, want %d", tc.method, tc.path, tc.token, w.Code, tc.want)
		}
	}
}

func TestEmptyTokenFailsClosed(t *testing.T) {
	h := RequireToken(TokenHeader, "", "denied", http.NotFoundHandler())
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest("GET", "/", nil))
	if w.Code != 403 {
		t.Fatal(w.Code)
	}
}

func TestControlBodies(t *testing.T) {
	c, _ := NewControl("private")
	read := func(w http.ResponseWriter, r *http.Request) {
		if _, err := r.Body.Read(make([]byte, 4096)); err != nil && strings.Contains(err.Error(), "too large") {
			w.WriteHeader(413)
		}
	}
	c.HandleFunc("POST /api/small", read)
	c.HandleBody("POST /api/large", 4096, read)
	post := func(path, kind string) int {
		r := httptest.NewRequest("POST", path, strings.NewReader(strings.Repeat("x", 2000)))
		r.Header.Set(TokenHeader, "private")
		r.Header.Set("Content-Type", kind)
		w := httptest.NewRecorder()
		c.ServeHTTP(w, r)
		return w.Code
	}
	if a, b, d := post("/api/small", "application/json"), post("/api/large", "application/json"), post("/api/large", "text/plain"); a != 413 || b != 200 || d != 415 {
		t.Fatal(a, b, d)
	}
	// fetch sends no Content-Type with a DELETE that has no body.
	c.HandleFunc("DELETE /api/small", func(http.ResponseWriter, *http.Request) {})
	for body, want := range map[string]int{"": 200, "x": 415} {
		r := httptest.NewRequest("DELETE", "/api/small", strings.NewReader(body))
		r.Header.Set(TokenHeader, "private")
		w := httptest.NewRecorder()
		c.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatal("DELETE", body, w.Code)
		}
	}
	for _, pattern := range []string{"/api/any", "GET /", " /api/x"} {
		func() {
			defer func() {
				if recover() == nil {
					t.Error("accepted pattern", pattern)
				}
			}()
			c.HandleFunc(pattern, read)
		}()
	}
}
