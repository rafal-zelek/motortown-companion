package main

import (
	"fmt"
	"log"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"github.com/wailsapp/go-webview2/pkg/edge"
	"golang.org/x/sys/windows"
)

var user32 = windows.NewLazySystemDLL("user32.dll")
var ui = map[string]*windows.LazyProc{}

//go:uintptrescapes
func win(fn string, args ...uintptr) uintptr {
	p := ui[fn]
	if p == nil {
		p = user32.NewProc(fn)
		ui[fn] = p
	}
	n, _, _ := p.Call(args...)
	return n
}
func init() {
	phoneMain = runPhone
}

type padState struct {
	packet       uint32
	buttons      uint16
	lt, rt       byte
	x, y, rx, ry int16
}
type rectangle struct{ left, top, right, bottom int32 }
type point struct{ x, y int32 }
type message struct {
	hwnd    uintptr
	msg     uint32
	w, l    uintptr
	ticks   uint32
	p       point
	private uint32
}

func gameWindow(h uintptr) bool {
	var pid uint32
	win("GetWindowThreadProcessId", h, uintptr(unsafe.Pointer(&pid)))
	log.Print("foreground pid ", pid)
	proc, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return false
	}
	defer windows.CloseHandle(proc)
	buf := make([]uint16, 1024)
	n := uint32(len(buf))
	return windows.QueryFullProcessImageName(proc, 0, &buf[0], &n) == nil && strings.EqualFold(filepath.Base(windows.UTF16ToString(buf)), "MotorTown-Win64-Shipping.exe")
}

type windowClass struct {
	size, style             uint32
	proc                    uintptr
	extraClass, extraWindow int32

	instance, icon, cursor, background, menu uintptr
	name                                     *uint16
	smallIcon                                uintptr
}

func runPhone(config windowConfig) {
	runtime.LockOSThread()
	windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED)
	win("SetThreadDpiAwarenessContext", ^uintptr(3))
	class, _ := syscall.UTF16PtrFromString("MotorTownPhoneHost")
	title, _ := syscall.UTF16PtrFromString("MotorTown Overlay")
	instance, _, _ := windows.NewLazySystemDLL("kernel32.dll").NewProc("GetModuleHandleW").Call(0)
	wc := windowClass{name: class, instance: instance, proc: user32.NewProc("DefWindowProcW").Addr(), cursor: win("LoadCursorW", 0, 32512)}
	wc.size = uint32(unsafe.Sizeof(wc))
	if win("RegisterClassExW", uintptr(unsafe.Pointer(&wc))) == 0 {
		fatal("Could not register the overlay window.", nil)
	}
	const passive = 0x080000A8

	hwnd := win("CreateWindowExW", passive, uintptr(unsafe.Pointer(class)), uintptr(unsafe.Pointer(title)), 0x86000000, 0, 0, 410, 820, 0, 0, instance, 0)
	if hwnd == 0 {
		fatal("Could not create the overlay window.", nil)
	}
	web := edge.NewChromium()
	web.DataPath = filepath.Join(os.Getenv("LOCALAPPDATA"), "MotorTownCompanion", "Overlay")
	web.SetErrorCallback(webViewFailed)
	web.AdditionalBrowserArgs = []string{"--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding"}
	closeRequested := false
	var focused bool
	var lease padFocus
	web.MessageCallback = func(s string, _ *edge.ICoreWebView2, _ *edge.ICoreWebView2WebMessageReceivedEventArgs) {
		if s == "back" {
			closeRequested = true
		}
		if strings.HasPrefix(s, "phone:") && len(s) < 140 {
			log.Print(s)
		}
	}
	web.Embed(hwnd)
	web.Resize()
	win("EnableWindow", hwnd, 0)
	web.Init(`window.addEventListener("error",e=>chrome.webview.postMessage("phone:error "+String(e.message).slice(0,100)));window.addEventListener("unhandledrejection",e=>chrome.webview.postMessage("phone:error "+String(e.reason).slice(0,100)))`)
	web.Navigate(config.local + "?phone")
	log.Println("embedded", config.local)
	launcher := newLauncher(config, instance)
	keys := loadBindings(hwnd, config.dir, launcher.view.Eval)
	launcher.bindings = keys
	xinput := windows.NewLazySystemDLL("xinput1_4.dll").NewProc("XInputGetState")
	round := windows.NewLazySystemDLL("gdi32.dll").NewProc("CreateRoundRectRgn")
	var game, prev uintptr
	var hold phoneHold
	var wheel wheelInput
	var scan, timeStep, repeat time.Time
	var old, pending uint16
	var blocked bool
	var shown, active bool
	var amount float64
	var lastHeight, lastLeft, lastBottom int32
	idx := -1
	readControls := func(now time.Time) (padState, uint16, wheelButton) {
		var pad padState
		if idx < 0 && now.After(scan) {
			scan = now.Add(time.Second)
			for i := 0; i < 4; i++ {
				res, _, _ := xinput.Call(uintptr(i), uintptr(unsafe.Pointer(&pad)))
				if res == 0 {
					idx = i
					log.Println("XInput", i)
					break
				}
			}
		}
		if idx >= 0 {
			res, _, _ := xinput.Call(uintptr(idx), uintptr(unsafe.Pointer(&pad)))
			if res != 0 {
				idx = -1
				log.Println("pad disconnected")
				if focused {
					closeRequested = true
				}
				pad = padState{}
			}
		}
		mask := pad.buttons & 0xf3ff
		if pad.lt > 128 {
			mask |= 0x0400
		}
		if pad.rt > 128 {
			mask |= 0x0800
		}
		wheelPress := wheel.poll(now, keys.recording == "record:wheel", keys.shortcuts)
		return pad, mask, wheelPress
	}
	var checkPaint, refresh time.Time
	var hotkey phoneAction
	var waiting, f24Deadline, closingUntil time.Time
	// Reserve F24 just for the duration of a controller activation.
	releaseF24 := func() {
		if !f24Deadline.IsZero() {
			win("UnregisterHotKey", hwnd, 2)
			f24Deadline = time.Time{}
		}
	}
	sendF24 := func() bool {
		if game == 0 || win("GetForegroundWindow") != game || !f24Deadline.IsZero() {
			return false
		}
		for _, key := range []uintptr{0x10, 0x11, 0x12, 0x5b, 0x5c, 0x87} {
			if win("GetAsyncKeyState", key)&0x8000 != 0 {
				return false
			}
		}
		if win("RegisterHotKey", hwnd, 2, 0x4000, 0x87) == 0 {
			return false
		}
		f24Deadline = time.Now().Add(time.Second)
		if win("GetForegroundWindow") != game {
			releaseF24()
			return false
		}
		// Win64 INPUT with a KEYBDINPUT union (32 bytes).
		type keyInput struct {
			kind           uint32
			_              uint32
			vk, scan       uint16
			flags, stamp   uint32
			_              uint32
			extra, padding uintptr
		}
		pair := [2]keyInput{{kind: 1, vk: 0x87}, {kind: 1, vk: 0x87, flags: 2}}
		size := unsafe.Sizeof(pair[0])
		n := win("SendInput", 2, uintptr(unsafe.Pointer(&pair[0])), size)
		log.Print("F24 events ", n)
		if n == 1 {
			win("SendInput", 1, uintptr(unsafe.Pointer(&pair[1])), size)
		}
		if n == 0 {
			releaseF24()
			return false
		}
		return true
	}
	reset := func() {
		waiting = time.Time{}
		win("EnableWindow", hwnd, 0)
		win("SetWindowLongPtrW", hwnd, ^uintptr(19), passive)
	}
	request := func() {
		win("SetWindowLongPtrW", hwnd, ^uintptr(19), 0x88)
		win("EnableWindow", hwnd, 1)
		if !shown {
			win("ShowWindow", hwnd, 4)
		}
		waiting = time.Now().Add(6 * time.Second)
		log.Println("activate phone", win("SetForegroundWindow", hwnd))
		if win("GetForegroundWindow") != hwnd {
			web.Eval("window.mtNotice?.('Click phone or use keyboard shortcut')")
		}
	}
	change := func(on bool) {
		closeRequested = false
		closingUntil = time.Time{}
		pending = 0
		focused = on
		lease.update(on, time.Now())
		if on {
			web.Focus()
			web.Eval("window.mtNotice?.('')")
		} else {
			if win("GetForegroundWindow") == hwnd {
				log.Print("return to game ", win("SetForegroundWindow", game))
			}
			reset()
		}
		log.Println("pad mode", on, "game foreground", win("GetForegroundWindow") == game)
		web.Eval(fmt.Sprintf("window.mtFocus?.(%t)", on))
	}
	log.Print("timer ", win("SetTimer", hwnd, 1, 16, 0))
	var msg message

	for {
		r := win("GetMessageW", uintptr(unsafe.Pointer(&msg)), 0, 0, 0)
		if int32(r) <= 0 {
			return
		}
		if msg.msg == 0x312 && msg.hwnd == hwnd {
			if msg.w == 2 {
				pending := !f24Deadline.IsZero()
				releaseF24()
				if pending && !focused && win("GetForegroundWindow") == game {
					log.Print("F24 received")
					request()
				}
			} else if msg.w == 1 {
				hotkey = expand
			} else if msg.w == 3 {
				hotkey = hide
			}
			continue
		}
		if msg.msg != 0x113 || msg.hwnd != hwnd {
			win("TranslateMessage", uintptr(unsafe.Pointer(&msg)))
			win("DispatchMessageW", uintptr(unsafe.Pointer(&msg)))
			continue
		}
		launcher.poll()
		now := time.Now()
		fg := win("GetForegroundWindow")
		if focused {
			lease.update(fg == hwnd, now)
		}
		if !f24Deadline.IsZero() && (fg != game || now.After(f24Deadline)) {
			releaseF24()
			if fg == game {
				web.Eval("window.mtNotice?.('Use keyboard shortcut')")
			}
		}
		if !waiting.IsZero() {
			if fg == hwnd {
				waiting = time.Time{}
				change(true)
			} else if now.After(waiting) || (fg != 0 && fg != game) {
				log.Print("activation expired ", fg)
				reset()
			} else if hotkey == expand && fg == game {
				hotkey = none
				request()
			}
		}
		if focused && fg == game {
			change(false)
		}
		if keys.recording != "" {
			if fg != launcher.hwnd {
				keys.command("record:cancel")
			} else {
				_, mask, press := readControls(now)
				keys.capture(mask, press)
				hold = phoneHold{}
				old, pending, blocked = mask, 0, mask != 0
				hotkey = none
				continue
			}
		}
		if fg == 0 {
			continue
		}
		if fg != prev {
			prev = fg
			if fg != hwnd && gameWindow(fg) {
				game = fg
				log.Print("matched game")
			}
		}
		if game == 0 || (fg != game && fg != hwnd) || win("IsWindow", game) == 0 {
			if focused {
				change(false)
			}
			if active {
				wheel = wheelInput{}
				active = false
				keys.unregister()

				hotkey = none
				web.Hide()
				win("ShowWindow", hwnd, 0)
				shown = false
				log.Print("phone hidden")
			}
			hold = phoneHold{}
			old, pending, blocked = 0, 0, false
			continue
		}
		var rect rectangle
		var origin point
		win("GetClientRect", game, uintptr(unsafe.Pointer(&rect)))
		win("ClientToScreen", game, uintptr(unsafe.Pointer(&origin)))
		if rect.bottom < 250 {
			continue
		}
		dt := math.Min(0.05, now.Sub(timeStep).Seconds())
		timeStep = now
		if focused {
			amount = math.Min(1, amount+dt*5)
		} else {
			amount = math.Max(0, amount-dt*5)
		}
		margin := rect.bottom / 48
		compact := float64(rect.bottom) * 0.38 * 4 / 3
		expanded := float64(rect.bottom - 2*margin)
		height := int32(math.Round(compact + (expanded-compact)*amount*amount*(3-2*amount)))
		width := height/2 + 40
		left, bottom := origin.x+max(0, margin-20), origin.y+rect.bottom-margin
		if !active {
			active = true
			log.Println("hotkey registered", keys.register())
		}
		// Keep polling shortcuts while hidden. Explicitly opened maps work on foot.
		visible := focused || !waiting.IsZero() || (!launcher.hidden && config.driving(now))
		if !visible && shown {
			web.Hide()
			win("ShowWindow", hwnd, 0)
			shown = false
			checkPaint = time.Time{}
			log.Println("phone hidden, manually:", launcher.hidden)
		}
		if visible && (!shown || height != lastHeight || left != lastLeft || bottom != lastBottom) {
			win("SetWindowPos", hwnd, ^uintptr(0), uintptr(left), uintptr(bottom-height), uintptr(width), uintptr(height), 0x50)
			radius := uintptr(width / 5)
			region, _, _ := round.Call(0, 0, uintptr(width+1), uintptr(height+1), radius, radius)
			win("SetWindowRgn", hwnd, region, 1)
			web.Resize()
			web.NotifyParentWindowPositionChanged()
			if !shown {
				if err := web.Show(); err != nil {
					log.Print("show ", err)
				}

			}
			checkPaint = now.Add(800 * time.Millisecond)
			dpi := win("GetDpiForWindow", hwnd)
			if dpi == 0 {
				dpi = 96
			}
			web.PutZoomFactor(float64(width-40) * 96 / (338 * float64(dpi)))
			if !shown {
				log.Println("visible", width, height, "game", rect.right, rect.bottom, "dpi", dpi)
			}
			shown = true
			lastHeight, lastLeft, lastBottom = height, left, bottom
		}
		if !checkPaint.IsZero() && now.After(checkPaint) {
			checkPaint = time.Time{}
			web.Eval(`(()=>{const c=document.querySelector("#map");chrome.webview.postMessage("phone:screen "+innerWidth+"x"+innerHeight+" canvas "+c?.width+"x"+c?.height+" "+document.visibilityState+" "+document.querySelector(".speed strong")?.textContent)})()`)
		}
		if shown && now.After(refresh) {
			refresh = now.Add(time.Second)
			win("SetWindowPos", hwnd, ^uintptr(0), 0, 0, 0, 0, 0x13)
		}
		pad, mask, wheelPress := readControls(now)
		both := keys.Open.Pad | keys.Hide.Pad
		if mask&both == 0 {
			blocked = false
		}
		action := hold.poll(now, mask, keys.shortcuts)
		if hold.action != none {
			pending, blocked = 0, true
		}
		if w := keys.wheelAction(wheelPress); w != none {
			action = w
		}
		fromKeyboard := hotkey != none
		if fromKeyboard {
			action = hotkey
			hotkey = none
		}
		switch action {
		case hide:
			launcher.hidden = true
			launcher.overlay()
			releaseF24()
			if !waiting.IsZero() {
				reset()
			}
			if focused {
				closeRequested = true
			}
		case expand:
			wasHidden := launcher.hidden
			launcher.hidden = false
			launcher.overlay()
			if !focused && fg == game && (!wasHidden || !config.driving(now)) {
				if fromKeyboard {
					request()
				} else if !sendF24() {
					web.Eval("window.mtNotice?.('Use keyboard shortcut')")
				}
			}
		}
		if focused && (closeRequested || win("GetAsyncKeyState", 27)&0x8000 != 0) {
			// Avoid returning a held B or shortcut to the game. Bound the wait
			// so a stuck button cannot trap focus.
			closeRequested = true
			if closingUntil.IsZero() {
				closingUntil = now.Add(1200 * time.Millisecond)
			}
			if mask&(both|0x2000) == 0 || now.After(closingUntil) {
				change(false)
			}
		} else if focused {
			// Defer individual shortcut buttons until release so a chord
			// never also activates a menu action.
			pressed := mask &^ old
			if !blocked {
				pending |= pressed & both
			}
			pressed = pressed&^both | (pending &^ mask)
			pending &= mask
			if mask&^old&15 != 0 {
				repeat = now.Add(350 * time.Millisecond)
			} else if mask&15 != 0 && now.After(repeat) {
				held := mask & 15
				if blocked {
					held &^= both
				}
				pressed |= held
				pending &^= held
				repeat = now.Add(115 * time.Millisecond)
			}
			axis := func(v int16) float64 {
				x := float64(v) / 32768
				if math.Abs(x) < .23 {
					return 0
				}
				return math.Copysign(math.Pow((math.Abs(x)-.23)/.77, 1.5), x)
			}
			x, y, z := axis(pad.x), axis(pad.y), axis(pad.ry)
			if pressed&0xf30f != 0 {
				log.Printf("phone button %04x", pressed)
			}
			if pressed != 0 || x != 0 || y != 0 || z != 0 {
				web.Eval(fmt.Sprintf("window.mtPad?.(%d,%.3f,%.3f,%.3f,%.4f)", pressed, x, y, z, dt))
			}
		}
		old = mask
	}
}
