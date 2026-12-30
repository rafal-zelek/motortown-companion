package main

import (
	"fmt"
	companion "github.com/rafal-zelek/motortown-companion"
	"github.com/wailsapp/go-webview2/pkg/edge"
	"golang.org/x/sys/windows"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"runtime"
	"strings"
	"testing"
	"time"
	"unsafe"
)

func TestBothViews(t *testing.T) {
	if os.Getenv("MT_TEST_WEBVIEW") != "1" {
		t.Skip()
	}
	assets, _ := fs.Sub(companion.Web, "web")
	mux := http.NewServeMux()
	mux.Handle("/", http.FileServer(http.FS(assets)))
	mux.HandleFunc("/api/settings", func(w http.ResponseWriter, _ *http.Request) { fmt.Fprint(w, `{"links":["http://192.168.1.1:33331/"]}`) })
	mux.HandleFunc("/api/integration", func(w http.ResponseWriter, _ *http.Request) {
		fmt.Fprint(w, `{"status":"Integration test","supported":true}`)
	})
	mux.HandleFunc("/api/live", func(w http.ResponseWriter, _ *http.Request) { http.Error(w, "test", 404) })
	srv := httptest.NewServer(mux)
	defer srv.Close()
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED)
	defer windows.CoUninitialize()
	win("SetThreadDpiAwarenessContext", ^uintptr(3))
	instance, _, _ := windows.NewLazySystemDLL("kernel32.dll").NewProc("GetModuleHandleW").Call(0)
	name, _ := windows.UTF16PtrFromString("Static")
	h := win("CreateWindowExW", 0x080000A8, uintptr(unsafe.Pointer(name)), 0, 0x86000000, 0, 0, 410, 820, 0, 0, instance, 0)
	phone := edge.NewChromium()
	phone.DataPath = os.Getenv("LOCALAPPDATA") + "\\MotorTownCompanion\\Overlay"
	phone.AdditionalBrowserArgs = []string{"--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding"}
	phone.Embed(h)
	phone.Resize()
	win("EnableWindow", h, 0)
	phone.Navigate(srv.URL + "/?phone")
	l := newLauncher(windowConfig{control: srv.URL + "/", local: srv.URL + "/", token: "test"}, instance)
	orig := l.view.MessageCallback
	done := false
	l.view.MessageCallback = func(msg string, a *edge.ICoreWebView2, b *edge.ICoreWebView2WebMessageReceivedEventArgs) {
		if strings.HasPrefix(msg, "paint:") {
			t.Log(msg)
			done = strings.HasPrefix(msg, "paint:visible:MotorTown:")
		} else {
			orig(msg, a, b)
		}
	}
	var msg message
	tick := win("SetTimer", 0, 0, 500, 0)
	defer win("KillTimer", 0, tick)
	deadline := time.Now().Add(7 * time.Second)
	for time.Now().Before(deadline) {
		if int32(win("GetMessageW", uintptr(unsafe.Pointer(&msg)), 0, 0, 0)) <= 0 {
			break
		}
		win("TranslateMessage", uintptr(unsafe.Pointer(&msg)))
		win("DispatchMessageW", uintptr(unsafe.Pointer(&msg)))
		l.poll()
		if msg.msg == 0x113 && msg.w == tick {
			bounds, err := l.view.GetController().GetBounds()
			t.Log(l.ready, bounds, err)
			l.view.Eval(`chrome.webview.postMessage("paint:"+document.visibilityState+":"+document.querySelector("h1")?.textContent+":"+innerWidth+"x"+innerHeight+":"+document.querySelector("main")?.offsetHeight)`)
		}
		if done && l.ready {
			return
		}
	}
	t.Fatal("no visible content")
}
