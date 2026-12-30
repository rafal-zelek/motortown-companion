package main

import (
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
	"github.com/rafal-zelek/motortown-mod-federation/modsui"
	"github.com/wailsapp/go-webview2/pkg/edge"
	"golang.org/x/sys/windows"
)

var appVersion = "v1.0.0"

// Used on the window thread only.
var quitting bool

// webViewFailed names the cause, because the WebView2 library ends the process
// after every error it reports.
func webViewFailed(err error) {
	if quitting {
		log.Print("WebView2: ", err)
		return
	}
	fatal("The app window failed. Repair or install the Microsoft Edge WebView2 Runtime and start Companion again.", err)
}

type launcher struct {
	hwnd          uintptr
	bindings      *bindings
	view          *edge.Chromium
	ready, hidden bool
	state         release.Info
	result        chan release.Info
	payload       chan []byte
}

func newLauncher(config windowConfig, instance uintptr) *launcher {
	l := &launcher{result: make(chan release.Info, 1), payload: make(chan []byte, 1)}
	name, _ := syscall.UTF16PtrFromString(launcherClass)
	title, _ := syscall.UTF16PtrFromString("MotorTown Companion")
	def := user32.NewProc("DefWindowProcW")
	proc := windows.NewCallback(func(h, m, w, p uintptr) uintptr {
		switch m {
		case 2:
			quitting = true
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
		fatal("Could not register the launcher window.", nil)
	}
	dpi := win("GetDpiForSystem")
	if dpi == 0 {
		dpi = 96
	}
	sw, sh := win("GetSystemMetrics", 0), win("GetSystemMetrics", 1)
	width, height := min(sw, 468*dpi/96), min(sh*9/10, 655*dpi/96)
	h := win("CreateWindowExW", 0, uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(title)), 0x02cf0000, (sw-width)/2, (sh-height)/2, width, height, 0, 0, instance, 0)
	if h == 0 {
		fatal("Could not create the launcher window.", nil)
	}
	l.hwnd = h
	view := edge.NewChromium()
	view.DataPath = filepath.Join(os.Getenv("LOCALAPPDATA"), "MotorTownCompanion", "Launcher")
	view.SetErrorCallback(webViewFailed)
	view.MessageCallback = func(msg string, _ *edge.ICoreWebView2, _ *edge.ICoreWebView2WebMessageReceivedEventArgs) {
		command, ok := strings.CutPrefix(msg, config.token+" ")
		if !ok {
			return
		}
		switch command {
		case "ready":
			if !l.ready {
				l.ready = true
				l.check()
			} else {
				// The page is new after a visit to the mods.
				l.publish()
				l.overlay()
			}
		case "map":
			if e := modsui.OpenURL(config.local); e != nil {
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
	view.Navigate(config.control + "?launcher#" + config.token)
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
			e = release.Replace(path, b, func(path string) error { return exec.Command(path, restartedFlag).Start() })
		}
		if e == nil {
			quitting = true
			win("PostQuitMessage", 0)
			return
		}
		log.Print(e)
		l.state = release.Info{Current: appVersion, Message: "Could not replace the app."}
		l.publish()
	default:
	}
}
