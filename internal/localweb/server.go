package localweb

import (
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// NewServer applies the rules shared by every listener. A page on another
// site must not read or change anything, even when its name resolves here.
// Pages may connect to this server and to the extra CSP sources in connect.
func NewServer(handler http.Handler, connect ...string) *http.Server {
	return &http.Server{
		Handler:           headers(connect, AllowHost(http.NewCrossOriginProtection().Handler(handler))),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
}

func headers(connect []string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sources := append([]string{"'self'"}, connect...)
		// Older Safari does not apply 'self' to WebSockets.
		if local, ok := r.Context().Value(http.LocalAddrContextKey).(*net.TCPAddr); ok {
			sources = append(sources, "ws://"+local.String())
			if local.IP.IsLoopback() {
				sources = append(sources, "ws://localhost:"+strconv.Itoa(local.Port))
			}
		}
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; connect-src "+strings.Join(sources, " ")+
			"; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		next.ServeHTTP(w, r)
	})
}

// AllowHost defeats DNS rebinding. The Host must be the address and port that
// accepted the connection, so it is always one of this computer's own
// addresses. Loopback connections may also use localhost.
func AllowHost(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		local, _ := r.Context().Value(http.LocalAddrContextKey).(*net.TCPAddr)
		if local == nil || !ownHost(r.Host, local) {
			http.Error(w, "Open Companion by its IP address.", http.StatusMisdirectedRequest)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func ownHost(value string, local *net.TCPAddr) bool {
	host, port, err := net.SplitHostPort(value)
	if err != nil {
		host, port = value, "80"
	}
	if port != strconv.Itoa(local.Port) {
		return false
	}
	return local.IP.IsLoopback() && strings.EqualFold(host, "localhost") || local.IP.Equal(net.ParseIP(host))
}
