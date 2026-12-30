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
func NewServer(handler http.Handler) *http.Server {
	return &http.Server{
		Handler:           AllowHost(http.NewCrossOriginProtection().Handler(handler)),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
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
