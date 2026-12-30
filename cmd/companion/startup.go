package main

import (
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"path/filepath"
	"runtime/debug"
	"sync"
	"time"
)

// Set by the Windows build, which has no console.
var alert func(message string)

// acquireInstance reports whether this process may run. If another copy is
// running, it brings that window to the front. wait allows for a previous
// copy that is still closing.
var acquireInstance func(wait time.Duration) bool

// restartedFlag marks the process that an update starts.
const restartedFlag = "--restarted"

// fatal is for errors that leave nothing to run. It never returns.
func fatal(cause string, err error) {
	message := cause
	if err != nil {
		message += "\n\n" + err.Error()
	}
	log.Print("fatal: ", message)
	if alert != nil {
		alert(message)
	}
	os.Exit(1)
}

// notify shows a problem that does not stop the app.
func notify(message string) {
	log.Print(message)
	if alert != nil {
		go alert(message)
	}
}

// listenRetry waits for a port that a closing process still holds.
func listenRetry(address string, wait time.Duration) (net.Listener, error) {
	deadline := time.Now().Add(wait)
	for {
		listener, err := net.Listen("tcp4", address)
		if err == nil || !time.Now().Before(deadline) {
			return listener, err
		}
		time.Sleep(100 * time.Millisecond)
	}
}

// logToFile keeps the log and the traces of crashes in dir.
func logToFile(dir string) error {
	out := &rotatingLog{path: filepath.Join(dir, "companion.log"), limit: 1 << 20}
	if err := out.open(); err != nil {
		return err
	}
	log.SetOutput(out)
	log.SetFlags(log.LstdFlags | log.Lmicroseconds)
	crash, err := os.OpenFile(filepath.Join(dir, "crash.log"), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0600)
	if err != nil {
		return err
	}
	return errors.Join(debug.SetCrashOutput(crash, debug.CrashOptions{}), crash.Close())
}

// rotatingLog keeps the current file and one full predecessor.
type rotatingLog struct {
	sync.Mutex
	path  string
	limit int64
	file  *os.File
	size  int64
}

func (l *rotatingLog) open() error {
	if err := os.MkdirAll(filepath.Dir(l.path), 0700); err != nil {
		return err
	}
	file, err := os.OpenFile(l.path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0600)
	if err != nil {
		return err
	}
	info, err := file.Stat()
	if err != nil {
		file.Close()
		return err
	}
	l.file, l.size = file, info.Size()
	return nil
}

func (l *rotatingLog) Write(p []byte) (int, error) {
	l.Lock()
	defer l.Unlock()
	if l.file != nil && l.size > 0 && l.size+int64(len(p)) > l.limit {
		// Windows cannot rename an open file.
		l.file.Close()
		l.file = nil
		if err := os.Rename(l.path, l.path+".1"); err != nil {
			os.Truncate(l.path, 0)
		}
	}
	if l.file == nil {
		if err := l.open(); err != nil {
			return 0, fmt.Errorf("log: %w", err)
		}
	}
	n, err := l.file.Write(p)
	l.size += int64(n)
	return n, err
}
