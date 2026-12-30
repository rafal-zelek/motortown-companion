package localweb

import (
	"net"
	"testing"
)

func TestOwnHost(t *testing.T) {
	loopback := &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 33331}
	lan := &net.TCPAddr{IP: net.IPv4(192, 168, 1, 20), Port: 33331}
	for _, tc := range []struct {
		host  string
		local *net.TCPAddr
		want  bool
	}{
		{"127.0.0.1:33331", loopback, true},
		{"localhost:33331", loopback, true},
		{"192.168.1.20:33331", lan, true},
		{"192.168.1.20", &net.TCPAddr{IP: lan.IP, Port: 80}, true},
		{"192.168.1.20", lan, false},
		{"192.168.1.20:80", lan, false},
		{"192.168.1.21:33331", lan, false},
		{"localhost:33331", lan, false},
		{"127.0.0.1:33331", lan, false},
		{"127.0.0.1:1", loopback, false},
		{"evil.example:33331", loopback, false},
		{"evil.example:33331", lan, false},
		{"127.0.0.1.evil.example:33331", loopback, false},
		{"", loopback, false},
	} {
		if got := ownHost(tc.host, tc.local); got != tc.want {
			t.Errorf("%q on %s: %t", tc.host, tc.local, got)
		}
	}
}
