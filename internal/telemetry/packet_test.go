package telemetry

import (
	"encoding/binary"
	"encoding/hex"
	"math"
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
	if f, ok := Decode(b); !ok || f.Position[0] != 100.5 || f.Position[1] != -200.25 || f.Limit == nil || *f.Limit != 80 || f.GameHour == nil || *f.GameHour != 13.5 {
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
	for _, hour := range []float32{0, 6, 19, 24, -1, 25, float32(math.NaN())} {
		binary.LittleEndian.PutUint32(b[272:], math.Float32bits(hour))
		f, ok := Decode(b)
		valid := hour >= 0 && hour <= 24
		if !ok || (f.GameHour != nil) != valid || valid && *f.GameHour != float64(hour) {
			t.Fatalf("invalid time handling for %v", hour)
		}
	}
	b[5] = 0
	binary.LittleEndian.PutUint16(b[6:], 145)
	if f, ok := Decode(b[:153]); !ok || f.Limit != nil || f.GameHour != nil {
		t.Fatal("no limit field in v1.0")
	}
	b[0] = 0
	if _, ok := Decode(b); ok {
		t.Fatal("invalid magic")
	}
}

func TestGPSFields(t *testing.T) {
	raw, err := os.ReadFile("../../cmd/mock/sample.hex")
	if err != nil {
		t.Fatal(err)
	}
	b, err := hex.DecodeString(strings.TrimSpace(string(raw)))
	if err != nil {
		t.Fatal(err)
	}
	b[157] = 2
	b[163] = 11
	binary.LittleEndian.PutUint32(b[234:], math.Float32bits(1658.414219))
	f, ok := Decode(b)
	if !ok || f.Autopilot != 2 || f.GPSKind != 11 || math.Abs(f.GPSMeters-1658.414219) > .001 {
		t.Fatal("GPS fields", f)
	}
	for _, m := range []float32{-1, float32(math.NaN()), float32(math.Inf(1))} {
		binary.LittleEndian.PutUint32(b[234:], math.Float32bits(m))
		if f, ok := Decode(b); !ok || f.GPSMeters != -1 {
			t.Fatal("invalid destination distance", f)
		}
	}
}
