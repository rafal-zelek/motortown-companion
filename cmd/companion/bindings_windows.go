package main

import (
	"encoding/json"
	"fmt"
	"log"
	"math/bits"
	"os"
	"path/filepath"
	"time"

	"github.com/rafal-zelek/motortown-companion/internal/jsonfile"
)

type bindings struct {
	shortcuts
	hwnd        uintptr
	file        string
	eval        func(string)
	recording   string
	editingHide bool
	until       time.Time
	ready       bool
	chord       uint16
}

func loadBindings(hwnd uintptr, dir string, eval func(string)) *bindings {
	file := filepath.Join(dir, "shortcuts.json")
	b := &bindings{shortcuts: defaults, hwnd: hwnd, file: file, eval: eval}
	if data, err := os.ReadFile(file); err == nil {
		b.shortcuts = decodeShortcuts(data)
	}
	return b
}
func (b *bindings) register() bool {
	open := win("RegisterHotKey", b.hwnd, 1, uintptr(b.Open.Mods)|0x4000, uintptr(b.Open.Key)) != 0
	hide := win("RegisterHotKey", b.hwnd, 3, uintptr(b.Hide.Mods)|0x4000, uintptr(b.Hide.Key)) != 0
	return open && hide
}
func (b *bindings) unregister() {
	win("UnregisterHotKey", b.hwnd, 1)
	win("UnregisterHotKey", b.hwnd, 3)
}
func (b *bindings) report(message string) {
	data, _ := json.Marshal(struct {
		shortcuts
		Message   string
		Recording bool
	}{b.shortcuts, message, b.recording != ""})
	b.eval("window.dispatchEvent(new CustomEvent('mt-bindings',{detail:" + string(data) + "}))")
}
func (b *bindings) finish(next shortcuts, message string) {
	b.recording = ""
	defer b.unregister()
	prev := b.shortcuts
	b.unregister()
	b.shortcuts = next
	if !next.valid() || !b.register() {
		b.unregister()
		b.shortcuts = prev
		b.register()
		b.report("Shortcut unavailable. Try another.")
		return
	}
	if next != prev {
		if err := jsonfile.Save(b.file, next); err != nil {
			log.Print(err)
			b.unregister()
			b.shortcuts = prev
			b.register()
			message = "Could not save shortcut."
		}
	}
	b.report(message)
}
func (b *bindings) command(s string) {
	switch s {
	case "bindings":
		b.report("")
	case "record:pad", "record:key", "hide:pad", "hide:key", "hide:wheel", "record:wheel":
		b.editingHide = s[:5] == "hide:"
		if b.editingHide {
			s = "record:" + s[5:]
		}
		b.recording = s
		b.ready = false
		b.chord = 0
		b.until = time.Now().Add(12 * time.Second)
		b.unregister()
	case "record:cancel":
		if b.recording != "" {
			b.finish(b.shortcuts, "Cancelled")
		}
	case "defaults":
		b.finish(defaults, "Defaults restored")
	default:
		next := b.shortcuts
		key := &next.Open
		if b.editingHide {
			key = &next.Hide
		}
		if b.recording == "record:key" {
			if n, err := fmt.Sscanf(s, "key:%d:%d", &key.Mods, &key.Key); n == 2 && err == nil {
				b.finish(next, "Keyboard shortcut saved")
			}
		}
	}
}
func (b *bindings) capture(mask uint16, wheel wheelButton) {
	if time.Now().After(b.until) || win("GetAsyncKeyState", 27)&0x8000 != 0 {
		b.finish(b.shortcuts, "Cancelled")
		return
	}
	if b.recording == "record:wheel" && wheel.Button != 0 {
		next := b.shortcuts
		if b.editingHide {
			next.Hide.Wheel = wheel
		} else {
			next.Open.Wheel = wheel
		}
		b.finish(next, "Wheel shortcut saved")
		return
	}
	if b.recording != "record:pad" {
		return
	}
	if !b.ready {
		b.ready = mask == 0
		return
	}
	if mask != 0 {
		if bits.OnesCount16(mask) > bits.OnesCount16(b.chord) {
			b.chord = mask
		}
		return
	}
	if b.chord == 0 {
		return
	}
	if b.chord == 0x2000 {
		b.finish(b.shortcuts, "Cancelled")
		return
	}
	if bits.OnesCount16(b.chord) < 2 {
		b.chord = 0
		b.report("Press two or more buttons together.")
		return
	}
	next := b.shortcuts
	if b.editingHide {
		next.Hide.Pad = b.chord
	} else {
		next.Open.Pad = b.chord
	}
	b.finish(next, "Controller shortcut saved")
}
