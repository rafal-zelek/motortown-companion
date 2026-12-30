// Package localweb holds the access rules of Companion's local HTTP servers.
package localweb

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"net/http"
	"strings"
)

// DefaultBody is the request size limit of routes that do not set their own.
const DefaultBody = 1024

// TokenHeader carries the launcher token. A browser cannot send it to another
// origin without a preflight, which no Companion server answers.
const TokenHeader = "X-Launcher"

func NewToken() string {
	var entropy [24]byte
	rand.Read(entropy[:])
	return hex.EncodeToString(entropy[:])
}

// RequireToken rejects requests whose header differs from token. An empty
// token rejects everything.
func RequireToken(header, token, denied string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if token == "" || subtle.ConstantTimeCompare([]byte(r.Header.Get(header)), []byte(token)) != 1 {
			http.Error(w, denied, http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// JSON limits an API route to JSON bodies of at most maxBody bytes. DELETE needs
// no body: a browser never sends it to another origin without a preflight.
func JSON(maxBody int64, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.Method != http.MethodGet && r.Method != http.MethodHead && (r.Method != http.MethodDelete || r.ContentLength != 0) && r.Header.Get("Content-Type") != "application/json" {
			http.Error(w, "Expected JSON", http.StatusUnsupportedMediaType)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, maxBody)
		next.ServeHTTP(w, r)
	})
}

// Control is the privileged API of the launcher. Every route registered here
// needs the launcher token.
type Control struct {
	token string
	mux   *http.ServeMux
}

func NewControl(token string) (*Control, error) {
	if token == "" {
		return nil, errors.New("the control API needs a launcher token")
	}
	return &Control{token: token, mux: http.NewServeMux()}, nil
}

// HandleFunc registers a route such as "POST /api/settings". The pattern
// must name its method. Request bodies are JSON of up to DefaultBody bytes.
func (c *Control) HandleFunc(pattern string, handler http.HandlerFunc) {
	c.HandleBody(pattern, DefaultBody, handler)
}

// HandleBody is HandleFunc with another limit on the request body.
func (c *Control) HandleBody(pattern string, maxBody int64, handler http.HandlerFunc) {
	if method, path, ok := strings.Cut(pattern, " "); !ok || method == "" || !strings.HasPrefix(path, "/api/") {
		panic("control route must be \"METHOD /api/…\": " + pattern)
	}
	c.mux.Handle(pattern, JSON(maxBody, handler))
}

func (c *Control) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	RequireToken(TokenHeader, c.token, "Open Settings in the Windows launcher.", c.mux).ServeHTTP(w, r)
}

// Handler is the whole control listener. Page and live need no token: a
// browser cannot attach one to a navigation or a WebSocket, and both are
// public on the LAN listener too.
func (c *Control) Handler(page, live, mods http.Handler) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", page)
	mux.Handle("GET /api/live", live)
	mux.Handle("/api/", c)
	if mods != nil {
		mux.Handle("/mods/", http.StripPrefix("/mods", mods))
	}
	return mux
}
