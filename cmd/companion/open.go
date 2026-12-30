package main

import (
	"net/http"
	"net/url"
	"os/exec"
	"runtime"
)

// openURL shows a page in the default browser. No shell reads the address.
func openURL(address string) error {
	switch runtime.GOOS {
	case "windows":
		return start("rundll32", "url.dll,FileProtocolHandler", address)
	case "darwin":
		return start("open", address)
	}
	return start("xdg-open", address)
}

func openFolder(path string) error {
	switch runtime.GOOS {
	case "windows":
		return start("explorer.exe", path)
	case "darwin":
		return start("open", path)
	}
	return start("xdg-open", path)
}

func start(name string, args ...string) error {
	command := exec.Command(name, args...)
	if err := command.Start(); err != nil {
		return err
	}
	go command.Wait()
	return nil
}

// rewrite sends requests for GitHub to a local stand-in during development.
type rewrite struct{ to *url.URL }

func (t rewrite) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.URL.Path = "/" + r.URL.Host + r.URL.Path
	r.URL.RawPath = ""
	r.URL.Scheme, r.URL.Host = t.to.Scheme, t.to.Host
	r.Host = t.to.Host
	return http.DefaultTransport.RoundTrip(r)
}
