package main

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"runtime"
	"testing"
	"time"
	"unsafe"

	companion "github.com/rafal-zelek/motortown-companion"
	"golang.org/x/sys/windows"
)

func TestLauncherWebView(t *testing.T) {
	if os.Getenv("MT_TEST_WEBVIEW") != "1" {
		t.Skip("requires WebView2")
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED)
	defer windows.CoUninitialize()
	assets, err := fs.Sub(companion.Web, "web")
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.Handle("/", http.FileServer(http.FS(assets)))
	mux.HandleFunc("/api/settings", func(w http.ResponseWriter, _ *http.Request) { w.Write([]byte(`{"links":[]}`)) })
	srv := httptest.NewServer(mux)
	defer srv.Close()
	instance, _, _ := windows.NewLazySystemDLL("kernel32.dll").NewProc("GetModuleHandleW").Call(0)
	l := newLauncher(windowConfig{control: srv.URL + "/", local: srv.URL + "/", token: "test"}, instance)
	var msg message
	tick := win("SetTimer", 0, 0, 50, 0)
	defer win("KillTimer", 0, tick)
	deadline := time.Now().Add(12 * time.Second)
	closed := false
	for time.Now().Before(deadline) {
		if int32(win("GetMessageW", uintptr(unsafe.Pointer(&msg)), 0, 0, 0)) <= 0 {
			if !closed {
				t.Fatal("closed before ready")
			}
			return
		}
		win("TranslateMessage", uintptr(unsafe.Pointer(&msg)))
		win("DispatchMessageW", uintptr(unsafe.Pointer(&msg)))
		l.poll()
		if l.ready && !l.state.Busy && !closed {
			t.Log(l.state.Message)
			closed = true
			name, _ := windows.UTF16PtrFromString("MotorTownCompanionWindow")
			h := win("FindWindowW", uintptr(unsafe.Pointer(name)), 0)
			var pid uint32
			win("GetWindowThreadProcessId", h, uintptr(unsafe.Pointer(&pid)))
			if pid != uint32(os.Getpid()) {
				t.Fatal("mismatched window")
			}
			win("PostMessageW", h, 0x10, 0, 0)
		}
	}
	t.Fatal("launcher did not initialize or close")
}
