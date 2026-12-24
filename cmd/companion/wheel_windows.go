package main

import (
	"golang.org/x/sys/windows"
	"time"
	"unsafe"
)

// WinMM exposes the first 32 buttons per logical joystick. Only read
// while learning or when the user has explicitly assigned a wheel button.
var winmm = windows.NewLazySystemDLL("winmm.dll")
var joyPos = winmm.NewProc("joyGetPosEx")
var joyCaps = winmm.NewProc("joyGetDevCapsW")

type wheelInput struct {
	scan time.Time
	ids  [16]uint32
	old  [16]uint32
}

func (w *wheelInput) poll(now time.Time, learn bool, keys shortcuts) wheelButton {
	if !learn && keys.Open.Wheel.Button == 0 && keys.Hide.Wheel.Button == 0 {
		return wheelButton{}
	}
	scan := !now.Before(w.scan)
	if scan {
		w.scan = now.Add(2 * time.Second)
	}
	var result wheelButton
	for i, id := range w.ids {
		if id == 0 && !scan {
			continue
		}
		info := [13]uint32{52, 0x80}
		rc, _, _ := joyPos.Call(uintptr(i), uintptr(unsafe.Pointer(&info)))
		if rc != 0 {
			w.ids[i] = 0
			continue
		}
		down := info[8]
		if id == 0 {
			var caps [728]byte
			rc, _, _ = joyCaps.Call(uintptr(i), uintptr(unsafe.Pointer(&caps)), unsafe.Sizeof(caps))
			if rc == 0 {
				w.ids[i] = *(*uint32)(unsafe.Pointer(&caps[0]))
			}
			w.old[i] = down
			continue
		}
		pressed := down &^ w.old[i]
		w.old[i] = down
		if !learn && id != keys.Open.Wheel.Device && id != keys.Hide.Wheel.Device {
			continue
		}
		if button := wheelEdge(id, pressed); button.Button != 0 {
			result = button
		}
	}
	return result
}
