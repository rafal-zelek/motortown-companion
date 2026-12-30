package main

import (
	"errors"
	"runtime"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

const launcherClass = "MotorTownCompanionWindow"

func init() {
	alert = func(message string) {
		text, err := windows.UTF16PtrFromString(message)
		if err != nil {
			return
		}
		title, _ := windows.UTF16PtrFromString("MotorTown Companion")
		windows.MessageBox(0, text, title, windows.MB_OK|windows.MB_ICONERROR|windows.MB_SETFOREGROUND)
	}
	acquireInstance = func(wait time.Duration) bool {
		// The mutex belongs to this thread. Windows releases it when the
		// process ends, however it ends.
		runtime.LockOSThread()
		name, _ := windows.UTF16PtrFromString(`Local\MotorTownCompanion`)
		mutex, err := windows.CreateMutex(nil, false, name)
		if mutex == 0 {
			fatal("Could not check whether Companion is already running.", err)
		}
		event, err := windows.WaitForSingleObject(mutex, uint32(wait.Milliseconds()))
		switch event {
		case windows.WAIT_OBJECT_0, windows.WAIT_ABANDONED:
			return true
		case uint32(windows.WAIT_TIMEOUT):
		default:
			fatal("Could not check whether Companion is already running.", err)
		}
		if wait > 0 {
			fatal("The previous version of Companion did not close. End it in Task Manager and start Companion again.", nil)
		}
		if !showRunning() {
			fatal("Companion is already running, but its window does not respond. End it in Task Manager and start Companion again.", errors.New("window not found"))
		}
		return false
	}
}

// showRunning brings the launcher window of the running copy to the front. That
// copy may still be starting.
func showRunning() bool {
	class, _ := windows.UTF16PtrFromString(launcherClass)
	for range 150 { // creating the first WebView2 can take seconds
		if h := win("FindWindowW", uintptr(unsafe.Pointer(class)), 0); h != 0 {
			if win("IsIconic", h) != 0 {
				win("ShowWindow", h, 9)
			}
			win("SetForegroundWindow", h)
			return true
		}
		time.Sleep(100 * time.Millisecond)
	}
	return false
}
