package telemetry

import (
	"encoding/binary"
	"math"
)

type Fix struct {
	Autopilot byte       `json:"autopilot_mode"`
	Driving   bool       `json:"-"`
	GPSKind   byte       `json:"destination_kind"`
	GPSMeters float64    `json:"destination_distance_m"`
	GameHour  *float64   `json:"time_of_day_h,omitempty"`
	Position  [3]float64 `json:"position_cm"`
	Rotation  [4]float64 `json:"rotation_xyzw"`
	Limit     *float64   `json:"road_speed_limit_kmh,omitempty"`
	Speed     float64    `json:"speed_kmh"`
}

func (f Fix) Yaw() float64 {
	q := f.Rotation
	return math.Atan2(2*(q[3]*q[2]+q[0]*q[1]), 1-2*(q[1]*q[1]+q[2]*q[2]))
}
func Decode(b []byte) (f Fix, ok bool) {
	if len(b) < 153 || string(b[:4]) != "MTTM" || b[4] != 1 || int(binary.LittleEndian.Uint16(b[6:])) != len(b)-8 {
		return
	}
	if b[5] == 1 && len(b) < 849 || b[5] >= 2 && len(b) < 858 {
		return
	}
	read := func(i int) float64 { return float64(math.Float32frombits(binary.LittleEndian.Uint32(b[i:]))) }
	for i := range f.Position {
		f.Position[i] = read(32 + i*4)
		if !(math.Abs(f.Position[i]) < 1e8) {
			return
		}
	}
	norm := 0.
	for i := range f.Rotation {
		f.Rotation[i] = read(44 + i*4)
		norm += f.Rotation[i] * f.Rotation[i]
	}
	if b[5] >= 1 {
		f.Autopilot = b[157]
		f.GPSKind = b[163]
		f.GPSMeters = read(234)
		if f.GPSKind == 0 || !(f.GPSMeters >= 0 && f.GPSMeters < 1e6) {
			f.GPSMeters = -1
		}
		hour := read(272)
		if hour >= 0 && hour <= 24 {
			f.GameHour = &hour
		}
		limit := read(230)
		if limit >= 0 && limit <= 500 {
			f.Limit = &limit
		}
	}
	f.Driving = b[145]&3 == 2
	f.Speed = math.Abs(read(124))
	return f, norm > .8 && norm < 1.2 && f.Speed < 2000
}
