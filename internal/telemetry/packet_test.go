package telemetry

import (
	"encoding/binary"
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
	if f, ok := Decode(b); !ok || f.Position[0] != 100.5 || f.Position[1] != -200.25 || f.Limit == nil || *f.Limit != 80 {
		t.Fatal(f)
	}
	for i := range b {
		if _, ok := Decode(b[:i]); ok {
			t.Fatal(i)
		}
	}
	binary.LittleEndian.PutUint32(b[230:], 0)
	if f, ok := Decode(b); !ok || f.Limit == nil || *f.Limit != 0 {
		t.Fatal("zero means no limit")
	}
	b[5] = 0
	binary.LittleEndian.PutUint16(b[6:], 145)
	if f, ok := Decode(b[:153]); !ok || f.Limit != nil {
		t.Fatal("no limit field in v1.0")
	}
	b[0] = 0
	if _, ok := Decode(b); ok {
		t.Fatal("invalid magic")
	}
}
