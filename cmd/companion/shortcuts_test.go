package main

import (
	"encoding/json"
	"testing"
	"time"
)

func TestShortcuts(t *testing.T) {
	var h phoneHold
	now := time.Now()
	for _, tc := range []struct {
		ms   int
		mask uint16
		want phoneAction
	}{
		{0, 257, none}, {499, 257, none}, {500, 257, expand}, {1500, 257, none}, {1510, 0, none}, {1600, 258, none}, {2100, 258, hide}, {2300, 258, none},
	} {
		if h.poll(now.Add(time.Duration(tc.ms)*time.Millisecond), tc.mask, defaults) != tc.want {
			t.Fatal(tc)
		}
	}
	k := defaults
	k.Open.Wheel = wheelButton{12, 32}
	k.Hide.Wheel = wheelButton{12, 2}
	if !k.valid() || k.wheelAction(wheelEdge(12, 1<<31)) != expand || k.wheelAction(wheelEdge(12, 2)) != hide || k.wheelAction(wheelEdge(21, 2)) != none || k.wheelAction(wheelEdge(12, 0)) != none {
		t.Fatal("wheel")
	}
	k.Hide.Wheel = k.Open.Wheel
	if k.valid() {
		t.Fatal("duplicate wheel")
	}
	k = defaults
	k.Hide.Pad = k.Open.Pad | 0x1000
	if k.valid() {
		t.Fatal("overlapping chord")
	}
}

func TestShortcutStorage(t *testing.T) {
	if decodeShortcuts([]byte(`{"Pad":258,"Key":119,"Mods":0}`)) != defaults {
		t.Fatal("old down binding not migrated")
	}
	k := defaults
	k.Open.Wheel = wheelButton{Device: 42, Button: 3}
	k.Hide.Wheel = wheelButton{Device: 42, Button: 12}
	k.Hide.Mods = 2
	k.Open.Pad = 192
	data, err := json.Marshal(k)
	if err != nil || decodeShortcuts(data) != k {
		t.Fatal("lost custom binding")
	}
}
