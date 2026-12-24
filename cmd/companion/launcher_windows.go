package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"

	"github.com/rafal-zelek/motortown-companion/internal/release"
	"github.com/wailsapp/go-webview2/pkg/edge"
	"golang.org/x/sys/windows"
)

var appVersion = "v1.0.0"
var launcherToken = func() string {
	var entropy [24]byte
	rand.Read(entropy[:])
	return hex.EncodeToString(entropy[:])
}()

type launcher struct {
	hwnd          uintptr
	bindings      *bindings
	view          *edge.Chromium
	ready, hidden bool
	state         release.Info
	result        chan release.Info
	payload       chan []byte
}

func newLauncher(url string, instance uintptr) *launcher {
	l := &launcher{result: make(chan release.Info, 1), payload: make(chan []byte, 1)}
	token := launcherToken
	name, _ := syscall.UTF16PtrFromString("MotorTownCompanionWindow")
	title, _ := syscall.UTF16PtrFromString("MotorTown Companion")
	def := user32.NewProc("DefWindowProcW")
	proc := windows.NewCallback(func(h, m, w, p uintptr) uintptr {
		switch m {
		case 2:
			win("PostQuitMessage", 0)
			return 0
		case 5:
			if l.view != nil {
				if w == 1 {
					l.view.Hide()
				} else {
					l.view.Resize()
					l.view.Show()
				}
			}
		case 3:
			if l.view != nil {
				l.view.NotifyParentWindowPositionChanged()
			}
		}
		r, _, _ := def.Call(h, m, w, p)
		return r
	})
	wc := windowClass{name: name, instance: instance, proc: proc, cursor: win("LoadCursorW", 0, 32512), background: 6}
	wc.size = uint32(unsafe.Sizeof(wc))
	if win("RegisterClassExW", uintptr(unsafe.Pointer(&wc))) == 0 {
		log.Fatal("launcher registration failed")
	}
	dpi := win("GetDpiForSystem")
	if dpi == 0 {
		dpi = 96
	}
	sw, sh := win("GetSystemMetrics", 0), win("GetSystemMetrics", 1)
	width, height := min(sw, 468*dpi/96), min(sh*9/10, 655*dpi/96)
	h := win("CreateWindowExW", 0, uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(title)), 0x02cf0000, (sw-width)/2, (sh-height)/2, width, height, 0, 0, instance, 0)
	if h == 0 {
		log.Fatal("launcher window failed")
	}
	l.hwnd = h
	view := edge.NewChromium()
	view.DataPath = filepath.Join(os.Getenv("LOCALAPPDATA"), "MotorTownCompanion", "Launcher")
	view.SetErrorCallback(func(e error) { log.Print(e) })
	view.MessageCallback = func(msg string, _ *edge.ICoreWebView2, _ *edge.ICoreWebView2WebMessageReceivedEventArgs) {
		command, ok := strings.CutPrefix(msg, token+" ")
		if !ok {
			return
		}
		switch command {
		case "ready":
			if !l.ready {
				l.ready = true
				l.check()
			}
		case "map":
			target := url + "/"
			if e := exec.Command("rundll32", "url.dll,FileProtocolHandler", target).Start(); e != nil {
				log.Print(e)
			}
		case "overlay":
			l.hidden = !l.hidden
			l.overlay()
		case "check":
			if !l.state.Busy {
				l.check()
			}
		default:
			if l.bindings != nil && !strings.HasPrefix(command, "update ") {
				l.bindings.command(command)
				return
			}
			if l.state.Version != "" && !l.state.Busy && command == "update "+l.state.Version {
				l.state.Busy = true
				l.state.Message = "Verifying update…"
				l.publish()
				go func(version string) {
					data, e := release.Download(appVersion, version)
					if e != nil {
						log.Print(e)
						message := "Update verification failed."
						if errors.Is(e, release.ErrRevoked) {
							message = "Release blocked or key retired."
						}
						if errors.Is(e, release.ErrPolicy) {
							message = "Could not verify update policy."
						}
						l.result <- release.Info{Current: appVersion, Message: message}
						return
					}
					l.payload <- data
				}(l.state.Version)
			}
		}
	}
	view.Embed(h)
	l.view = view
	view.Resize()
	view.Navigate(url + "/?launcher#" + token)
	win("ShowWindow", h, 4)
	if err := view.Show(); err != nil {
		log.Print("launcher visibility: ", err)
	}
	return l
}
func (l *launcher) overlay() {
	if l.ready {
		l.view.Eval(fmt.Sprintf("window.mtOverlay?.(%t)", !l.hidden))
	}
}
func (l *launcher) publish() {
	data, _ := json.Marshal(l.state)
	l.view.Eval("window.mtUpdate?.(" + string(data) + ")")
}
func (l *launcher) check() {
	l.state = release.Info{Current: appVersion, Busy: true, Message: "Checking for updates…"}
	l.publish()
	go func() { l.result <- release.Check(appVersion) }()
}
func (l *launcher) poll() {
	select {
	case l.state = <-l.result:
		l.publish()
	case b := <-l.payload:
		path, e := os.Executable()
		if e == nil {
			e = release.Replace(path, b, func(path string) error { return exec.Command(path).Start() })
		}
		if e == nil {
			win("PostQuitMessage", 0)
			return
		}
		log.Print(e)
		l.state = release.Info{Current: appVersion, Message: "Could not replace the app."}
		l.publish()
	default:
	}
}
