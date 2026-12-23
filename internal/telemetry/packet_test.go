package telemetry

import (
	"encoding/hex"
	"os"
	"strings"
	"testing"
)

func TestWire(t *testing.T) {
	h, err := os.ReadFile("../../cmd/mock/sample.hex")
	if err != nil {
		t.Fatal(err)
	}
	b, err := hex.DecodeString(strings.TrimSpace(string(h)))
	if err != nil {
		t.Fatal(err)
	}
	if f, ok := Decode(b); !ok || f.Position[0] != 100.5 || f.Position[1] != -200.25 {
		t.Fatal(f)
	}
	for i := range b {
		if _, ok := Decode(b[:i]); ok {
			t.Fatal(i)
		}
	}
	b[0] = 0
	if _, ok := Decode(b); ok {
		t.Fatal("invalid magic")
	}
}
