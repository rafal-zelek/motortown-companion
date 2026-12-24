package main

import (
	"encoding/json"
	"math/bits"
	"time"
)

type shortcut struct {
	Wheel     wheelButton
	Pad       uint16
	Key, Mods uint32
}

type shortcuts struct{ Open, Hide shortcut }

var defaults = shortcuts{Open: shortcut{Pad: 0x101, Key: 0x77}, Hide: shortcut{Pad: 0x102, Key: 0x78}}

func (s shortcuts) valid() bool {
	a, b := s.Open, s.Hide
	common := a.Pad & b.Pad
	return (a.Wheel.Button == 0 || a.Wheel != b.Wheel) && a.valid() && b.valid() && common != a.Pad && common != b.Pad && (a.Key != b.Key || a.Mods != b.Mods)
}

func (s shortcut) valid() bool {
	k := s.Key
	return bits.OnesCount16(s.Pad) >= 2 && s.Mods <= 7 && !(s.Mods&1 != 0 && k == 115) &&
		(k >= 112 && k <= 122 || s.Mods&3 != 0 && (k >= 48 && k <= 57 || k >= 65 && k <= 90))
}

type phoneAction int

const (
	none phoneAction = iota
	expand
	hide
)

type phoneHold struct {
	action phoneAction
	since  time.Time
	fired  bool
}

func (h *phoneHold) poll(now time.Time, mask uint16, keys shortcuts) phoneAction {
	a := none
	switch {
	case mask&keys.Hide.Pad == keys.Hide.Pad:
		a = hide
	case mask&keys.Open.Pad == keys.Open.Pad:
		a = expand
	}
	if a != h.action {
		*h = phoneHold{action: a, since: now}
	}
	if a == none || h.fired || now.Sub(h.since) < 500*time.Millisecond {
		return none
	}
	h.fired = true
	return a
}

type wheelButton struct {
	Device uint32
	Button int
}

func wheelEdge(id, pressed uint32) wheelButton {
	if bits.OnesCount32(pressed) != 1 {
		return wheelButton{}
	}
	return wheelButton{id, bits.TrailingZeros32(pressed) + 1}
}
func (s shortcuts) wheelAction(b wheelButton) phoneAction {
	if b.Button == 0 {
		return none
	}
	if b == s.Hide.Wheel {
		return hide
	}
	if b == s.Open.Wheel {
		return expand
	}
	return none
}

func decodeShortcuts(data []byte) shortcuts {
	var s shortcuts
	if json.Unmarshal(data, &s) == nil && s.valid() {
		return s
	}
	var old shortcut
	if json.Unmarshal(data, &old) == nil && old.valid() {
		if old.Pad == defaults.Hide.Pad {
			old.Pad = defaults.Open.Pad
		}
		migrated := shortcuts{Open: old, Hide: defaults.Hide}
		if migrated.valid() {
			return migrated
		}
	}

	return defaults
}
